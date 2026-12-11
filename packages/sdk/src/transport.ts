import type { IngestBatch, KeelEvent } from './types';

export interface TransportOptions {
  endpoint: string;
  key: string;
  /** Flush when this many events are queued. */
  maxBatch?: number;
  /** Flush at least this often (ms). 0 disables the timer. */
  flushIntervalMs?: number;
  /** Attempts per batch before it is dropped. */
  maxAttempts?: number;
  fetchImpl?: typeof fetch;
  onError?: (err: unknown, dropped: KeelEvent[]) => void;
}

/**
 * Batched, retrying event queue. Used by both the server SDK and the browser snippet.
 * Events are never sent one request per event; ordering inside a batch is preserved.
 */
export class Transport {
  private queue: KeelEvent[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private inflight: Promise<void> = Promise.resolve();
  private readonly opts: Required<Omit<TransportOptions, 'fetchImpl' | 'onError'>> &
    Pick<TransportOptions, 'fetchImpl' | 'onError'>;

  constructor(opts: TransportOptions) {
    this.opts = { maxBatch: 25, flushIntervalMs: 2000, maxAttempts: 4, ...opts };
    if (this.opts.flushIntervalMs > 0) {
      this.timer = setInterval(() => void this.flush(), this.opts.flushIntervalMs);
      const t = this.timer as unknown as { unref?: () => void };
      t.unref?.();
    }
  }

  get size(): number {
    return this.queue.length;
  }

  push(event: KeelEvent): void {
    this.queue.push(event);
    if (this.queue.length >= this.opts.maxBatch) void this.flush();
  }

  /** Sends everything queued so far. Resolves when the network attempt settles. */
  flush(): Promise<void> {
    if (this.queue.length === 0) return this.inflight;
    const batch = this.queue.splice(0, this.queue.length);
    this.inflight = this.inflight.then(() => this.send(batch));
    return this.inflight;
  }

  /** Synchronous best-effort send for page unload (browser only). */
  beacon(): void {
    if (this.queue.length === 0) return;
    const batch = this.queue.splice(0, this.queue.length);
    const nav = (globalThis as { navigator?: Navigator }).navigator;
    const body: IngestBatch = { sentAt: Date.now(), events: batch };
    const url = `${this.opts.endpoint}?key=${encodeURIComponent(this.opts.key)}`;
    if (nav?.sendBeacon) {
      const ok = nav.sendBeacon(url, new Blob([JSON.stringify(body)], { type: 'text/plain' }));
      if (ok) return;
    }
    void this.send(batch, true);
  }

  close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    return this.flush();
  }

  private async send(batch: KeelEvent[], keepalive = false): Promise<void> {
    const f = this.opts.fetchImpl ?? fetch;
    const body: IngestBatch = { sentAt: Date.now(), events: batch };
    let lastErr: unknown = null;
    for (let attempt = 1; attempt <= this.opts.maxAttempts; attempt++) {
      try {
        const res = await f(this.opts.endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-keel-key': this.opts.key },
          body: JSON.stringify(body),
          keepalive,
        });
        if (res.ok) return;
        // 4xx other than 429 will not succeed on retry.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          lastErr = new Error(`ingest rejected: ${res.status}`);
          break;
        }
        lastErr = new Error(`ingest failed: ${res.status}`);
      } catch (err) {
        lastErr = err;
      }
      if (attempt < this.opts.maxAttempts) {
        await new Promise((r) => setTimeout(r, Math.min(4000, 200 * 2 ** (attempt - 1))));
      }
    }
    this.opts.onError?.(lastErr, batch);
  }
}
