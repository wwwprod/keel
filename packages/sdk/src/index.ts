import { Transport } from './transport';
import { EVENTS, uid, type KeelEvent, type ResolvedPrompt } from './types';
import { redactDeep } from './redact';

export * from './types';
export { redactText, redactDeep, emptyCounts, type RedactionCount } from './redact';
export { Transport } from './transport';

export interface KeelOptions {
  /** Console base URL, e.g. http://localhost:4100 */
  host: string;
  /** Server key (sk_...). Never ship it to the browser. */
  secretKey: string;
  flushIntervalMs?: number;
  fetchImpl?: typeof fetch;
  /** Logs ingest failures to stderr. */
  debug?: boolean;
  /**
   * Redact emails, phone numbers, card numbers, SSNs and street addresses from transcripts
   * and tool payloads before they leave the process. On by default.
   */
  redact?: boolean;
}

export interface TraceContext {
  sessionId: string;
  conversationId: string;
  userId?: string;
  prompt?: ResolvedPrompt | null;
  /** Customer turns before this request, for stateless servers that create one trace per request. */
  priorTurns?: number;
}

type Usage = { input_tokens?: number; output_tokens?: number; prompt_tokens?: number; completion_tokens?: number };

/**
 * Server-side client. One instance per process.
 *
 *   const keel = new Keel({ host, secretKey });
 *   const prompt = await keel.prompts.resolve('support-agent', { sessionId, fallback });
 *   const trace = keel.trace({ sessionId, conversationId, prompt });
 *   const openai = trace.wrap(new OpenAI());
 */
export class Keel {
  readonly transport: Transport;
  private readonly host: string;
  private readonly secretKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly promptCache = new Map<string, { at: number; value: ResolvedPrompt }>();

  constructor(private readonly opts: KeelOptions) {
    this.host = opts.host.replace(/\/$/, '');
    this.secretKey = opts.secretKey;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.transport = new Transport({
      endpoint: `${this.host}/api/v1/events`,
      key: opts.secretKey,
      flushIntervalMs: opts.flushIntervalMs ?? 1000,
      fetchImpl: this.fetchImpl,
      onError: (err, dropped) => {
        if (opts.debug) console.error(`[keel] dropped ${dropped.length} events`, err);
      },
    });
  }

  /** Records any custom server-side event. */
  track(e: { type: string; sessionId: string; conversationId?: string; userId?: string; props?: Record<string, unknown> }): void {
    const event: KeelEvent = { id: uid('ev_'), ts: Date.now(), source: 'server', ...e };
    this.transport.push(event);
  }

  readonly prompts = {
    /**
     * Returns the prompt this session should use: the active version, or the
     * experiment arm it is assigned to. Assignment is sticky per session.
     * Falls back to `fallback` if the console is unreachable, so the product never breaks.
     */
    resolve: async (
      slug: string,
      opts: { sessionId: string; fallback: string; model?: string },
    ): Promise<ResolvedPrompt> => {
      const key = `${slug}:${opts.sessionId}`;
      const hit = this.promptCache.get(key);
      if (hit && Date.now() - hit.at < 5 * 60_000) return hit.value;
      try {
        const url = `${this.host}/api/v1/prompts/${encodeURIComponent(slug)}/resolve?sessionId=${encodeURIComponent(opts.sessionId)}`;
        const res = await this.fetchImpl(url, { headers: { 'x-keel-key': this.secretKey }, cache: 'no-store' });
        if (!res.ok) throw new Error(`resolve failed: ${res.status}`);
        const value = (await res.json()) as ResolvedPrompt;
        this.promptCache.set(key, { at: Date.now(), value });
        return value;
      } catch (err) {
        if (this.opts.debug) console.error('[keel] prompt resolve failed, using fallback', err);
        return {
          slug,
          versionId: 'local',
          version: 0,
          content: opts.fallback,
          model: opts.model ?? 'gpt-5.4-mini',
          experimentId: null,
          variant: null,
          tools: null,
        };
      }
    },
  };

  /** Whether outgoing transcripts and tool payloads are redacted. */
  get redacts(): boolean {
    return this.opts.redact !== false;
  }

  trace(ctx: TraceContext): Trace {
    return new Trace(this, ctx);
  }

  flush(): Promise<void> {
    return this.transport.flush();
  }

  shutdown(): Promise<void> {
    return this.transport.close();
  }
}

export class Trace {
  readonly traceId = uid('tr_');
  private turn = 0;

  constructor(private readonly keel: Keel, readonly ctx: TraceContext) {
    this.turn = ctx.priorTurns ?? 0;
  }

  private emit(type: string, rawProps: Record<string, unknown>): void {
    const props = this.keel.redacts ? redactDeep(rawProps) : rawProps;
    this.keel.track({
      type,
      sessionId: this.ctx.sessionId,
      conversationId: this.ctx.conversationId,
      userId: this.ctx.userId,
      props: {
        traceId: this.traceId,
        promptVersionId: this.ctx.prompt?.versionId ?? null,
        experimentId: this.ctx.prompt?.experimentId ?? null,
        variant: this.ctx.prompt?.variant ?? null,
        ...props,
      },
    });
  }

  /** Canonical transcript entry. Call for every user and assistant message. */
  message(role: 'user' | 'assistant', content: string, meta: Record<string, unknown> = {}): void {
    if (role === 'user') this.turn += 1;
    this.emit(EVENTS.message, { role, content, turn: this.turn, ...meta });
  }

  /** Runs a tool and records name, arguments, result summary, latency and errors. */
  async tool<T>(name: string, args: unknown, fn: () => Promise<T> | T): Promise<T> {
    const start = performance.now();
    try {
      const result = await fn();
      this.emit(EVENTS.toolCall, {
        name,
        args,
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        result: summarize(result),
        turn: this.turn,
      });
      return result;
    } catch (err) {
      this.emit(EVENTS.toolCall, {
        name,
        args,
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        error: err instanceof Error ? err.message : String(err),
        turn: this.turn,
      });
      throw err;
    }
  }

  /** Records a model call you made yourself (any provider). */
  llmCall(call: {
    model: string;
    latencyMs: number;
    inputTokens?: number;
    outputTokens?: number;
    ok: boolean;
    error?: string;
    finishReason?: string | null;
    toolCalls?: string[];
  }): void {
    this.emit(EVENTS.llmCall, { ...call, turn: this.turn });
  }

  /**
   * Returns the same OpenAI client with `responses.create` and
   * `chat.completions.create` traced. Nothing else about the client changes.
   */
  wrap<C extends object>(client: C): C {
    const trace = this;
    const instrument = (target: { create: (...a: unknown[]) => Promise<unknown> }) =>
      new Proxy(target, {
        get(t, prop, recv) {
          const v = Reflect.get(t, prop, recv);
          if (prop !== 'create' || typeof v !== 'function') return v;
          return async (...args: unknown[]) => {
            const params = (args[0] ?? {}) as { model?: string; stream?: boolean };
            const start = performance.now();
            try {
              const res = (await v.apply(t, args)) as {
                usage?: Usage;
                model?: string;
                status?: string;
                output?: Array<{ type: string; name?: string }>;
                choices?: Array<{ finish_reason?: string; message?: { tool_calls?: Array<{ function?: { name?: string } }> } }>;
              };
              if (!params.stream) {
                const toolCalls =
                  res.output?.filter((o) => o.type === 'function_call').map((o) => o.name ?? '') ??
                  res.choices?.[0]?.message?.tool_calls?.map((c) => c.function?.name ?? '') ??
                  [];
                trace.llmCall({
                  model: res.model ?? params.model ?? 'unknown',
                  latencyMs: Math.round(performance.now() - start),
                  inputTokens: res.usage?.input_tokens ?? res.usage?.prompt_tokens,
                  outputTokens: res.usage?.output_tokens ?? res.usage?.completion_tokens,
                  ok: true,
                  finishReason: res.choices?.[0]?.finish_reason ?? res.status ?? null,
                  toolCalls,
                });
              }
              return res;
            } catch (err) {
              trace.llmCall({
                model: params.model ?? 'unknown',
                latencyMs: Math.round(performance.now() - start),
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              });
              throw err;
            }
          };
        },
      });

    return new Proxy(client, {
      get(t, prop, recv) {
        const v = Reflect.get(t, prop, recv) as unknown;
        if (prop === 'responses' && v && typeof v === 'object') return instrument(v as never);
        if (prop === 'chat' && v && typeof v === 'object') {
          return new Proxy(v as object, {
            get(ct, cp, cr) {
              const cv = Reflect.get(ct, cp, cr) as unknown;
              return cp === 'completions' && cv && typeof cv === 'object' ? instrument(cv as never) : cv;
            },
          });
        }
        return v;
      },
    }) as C;
  }
}

/** Keeps tool results small enough to store; full payloads stay in the product. */
export function summarize(value: unknown, max = 600): unknown {
  if (value == null) return value;
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  if (s.length <= max) return typeof value === 'string' ? value : JSON.parse(s);
  return s.slice(0, max) + '…';
}
