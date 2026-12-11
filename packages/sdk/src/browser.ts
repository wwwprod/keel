/**
 * Keel browser snippet. Loaded with:
 *
 *   <script src="https://<console>/sdk/keel.js" data-key="pk_..." defer></script>
 *
 * Captures sessions, page views, clicks, rage clicks, scroll depth, visibility and
 * unload automatically, plus chat-specific behavior through `keel.chat.*` and
 * DOM conventions (data-keel-role="assistant-message" for copy and link capture).
 */
import { Transport } from './transport';
import { EVENTS, uid, type KeelEvent } from './types';

type Props = Record<string, unknown>;

const SESSION_TIMEOUT_MS = 30 * 60_000;
const LS = {
  aid: 'keel_aid',
  sid: 'keel_sid',
  last: 'keel_last',
  traffic: 'keel_traffic',
  user: 'keel_uid',
};

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function currentScript(): HTMLScriptElement | null {
  const s = document.currentScript as HTMLScriptElement | null;
  if (s) return s;
  return document.querySelector('script[src*="/sdk/keel.js"]');
}

function labelOf(el: Element): string {
  const explicit = el.getAttribute('data-keel-click') || el.getAttribute('aria-label');
  if (explicit) return explicit.slice(0, 80);
  const text = (el as HTMLElement).innerText || el.textContent || '';
  return text.trim().replace(/\s+/g, ' ').slice(0, 80);
}

class KeelBrowser {
  readonly ready = true;
  private transport: Transport;
  private anonymousId: string;
  private sessionId: string;
  private userId: string | undefined;
  private traffic: string;
  private sessionStartedAt = Date.now();
  private pageLoadedAt = Date.now();
  private path = location.pathname;
  private maxScroll = 0;
  private lastClick: { el: Element | null; at: number; n: number } = { el: null, at: 0, n: 0 };

  constructor(private readonly key: string, host: string, traffic: string | null) {
    this.transport = new Transport({ endpoint: `${host}/api/v1/events`, key, flushIntervalMs: 3000, maxBatch: 20 });
    const ls = store();
    this.anonymousId = ls?.getItem(LS.aid) || uid('an_');
    ls?.setItem(LS.aid, this.anonymousId);
    this.userId = ls?.getItem(LS.user) || undefined;
    this.traffic = traffic || ls?.getItem(LS.traffic) || 'live';

    const last = Number(ls?.getItem(LS.last) || 0);
    const existing = ls?.getItem(LS.sid);
    if (existing && Date.now() - last < SESSION_TIMEOUT_MS) {
      this.sessionId = existing;
      this.sessionStartedAt = Number(ls?.getItem('keel_started') || Date.now());
    } else {
      ls?.setItem('keel_started', String(this.sessionStartedAt));
      this.sessionId = uid('se_');
      ls?.setItem(LS.sid, this.sessionId);
      this.emit(EVENTS.sessionStart, {
        landing: location.pathname + location.search,
        referrer: document.referrer || null,
        userAgent: navigator.userAgent,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        traffic: this.traffic,
        language: navigator.language,
      });
    }
    this.touch();
    this.pageView();
    this.bind();
  }

  private touch(): void {
    store()?.setItem(LS.last, String(Date.now()));
  }

  private emit(type: string, props: Props = {}, conversationId?: string): void {
    const event: KeelEvent = {
      id: uid('ev_'),
      type,
      ts: Date.now(),
      sessionId: this.sessionId,
      anonymousId: this.anonymousId,
      userId: this.userId,
      conversationId,
      source: 'browser',
      props: { path: location.pathname, ...props },
    };
    this.transport.push(event);
    this.touch();
  }

  private pageView(): void {
    this.emit(EVENTS.pageView, { title: document.title, search: location.search || null });
  }

  private flushScroll(): void {
    if (this.maxScroll > 0) this.emit(EVENTS.scrollDepth, { path: this.path, maxPct: this.maxScroll });
    this.maxScroll = 0;
  }

  private onRoute = (): void => {
    if (location.pathname === this.path) return;
    this.flushScroll();
    this.path = location.pathname;
    // Let the framework update document.title first.
    setTimeout(() => this.pageView(), 50);
  };

  private bind(): void {
    for (const m of ['pushState', 'replaceState'] as const) {
      const orig = history[m];
      history[m] = function (this: History, ...args: Parameters<History['pushState']>) {
        const r = orig.apply(this, args);
        window.dispatchEvent(new Event('keel:route'));
        return r;
      };
    }
    window.addEventListener('popstate', this.onRoute);
    window.addEventListener('keel:route', this.onRoute);

    document.addEventListener(
      'click',
      (e) => {
        const target = e.target as Element | null;
        if (!target?.closest) return;
        const el = target.closest('[data-keel-click],a,button,[role="button"]');
        if (!el) return;
        const now = Date.now();
        if (this.lastClick.el === el && now - this.lastClick.at < 700) {
          this.lastClick.n += 1;
          if (this.lastClick.n === 3) this.emit(EVENTS.rageClick, { label: labelOf(el) });
        } else {
          this.lastClick = { el, at: now, n: 1 };
        }
        this.lastClick.at = now;

        const assistant = el.closest('[data-keel-role="assistant-message"]');
        if (assistant && el.tagName === 'A') {
          this.emit(
            EVENTS.linkClick,
            { href: (el as HTMLAnchorElement).getAttribute('href'), label: labelOf(el), messageId: assistant.getAttribute('data-keel-message') },
            assistant.getAttribute('data-keel-conversation') || undefined,
          );
          return;
        }
        this.emit(EVENTS.click, {
          label: labelOf(el),
          tag: el.tagName.toLowerCase(),
          href: el.getAttribute('href'),
          component: el.closest('[data-keel-component]')?.getAttribute('data-keel-component') ?? null,
        });
      },
      true,
    );

    document.addEventListener('copy', () => {
      const sel = document.getSelection();
      const node = sel?.anchorNode;
      const el = node && (node.nodeType === 1 ? (node as Element) : node.parentElement);
      const assistant = el?.closest('[data-keel-role="assistant-message"]');
      if (!assistant) return;
      this.emit(
        EVENTS.copy,
        { chars: sel?.toString().length ?? 0, messageId: assistant.getAttribute('data-keel-message') },
        assistant.getAttribute('data-keel-conversation') || undefined,
      );
    });

    window.addEventListener(
      'scroll',
      () => {
        const h = document.documentElement;
        const max = h.scrollHeight - h.clientHeight;
        if (max <= 0) return;
        const pct = Math.min(100, Math.round((h.scrollTop / max) * 100));
        if (pct > this.maxScroll) this.maxScroll = pct;
      },
      { passive: true },
    );

    document.addEventListener('visibilitychange', () => {
      this.emit(EVENTS.visibility, { state: document.visibilityState });
      if (document.visibilityState === 'hidden') {
        this.flushScroll();
        this.transport.beacon();
      }
    });

    window.addEventListener('pagehide', () => {
      this.flushScroll();
      // Fired on every full page unload; the console treats the last one as the end of the visit.
      this.emit(EVENTS.pageExit, { durationMs: Date.now() - this.pageLoadedAt, sessionDurationMs: Date.now() - this.sessionStartedAt, exitPath: location.pathname });
      this.transport.beacon();
    });
  }

  // ---- public API --------------------------------------------------------

  track(type: string, props: Props = {}, conversationId?: string): void {
    this.emit(type, props, conversationId);
  }

  identify(userId: string, traits: Props = {}): void {
    this.userId = userId;
    store()?.setItem(LS.user, userId);
    this.emit(EVENTS.identify, traits);
  }

  getSessionId(): string {
    return this.sessionId;
  }

  getAnonymousId(): string {
    return this.anonymousId;
  }

  flush(): Promise<void> {
    return this.transport.flush();
  }

  readonly chat = {
    open: (props: Props = {}) => this.emit(EVENTS.chatOpen, props),
    close: (props: Props = {}, conversationId?: string) => this.emit(EVENTS.chatClose, props, conversationId),
    /** typingMs: first keystroke to send. edits: deletions while composing. */
    sent: (p: { conversationId: string; text: string; typingMs?: number; edits?: number; pastes?: number; viaSuggestion?: boolean }) =>
      this.emit(
        EVENTS.messageSent,
        { chars: p.text.length, text: p.text.slice(0, 500), typingMs: p.typingMs ?? null, edits: p.edits ?? 0, pastes: p.pastes ?? 0, viaSuggestion: !!p.viaSuggestion },
        p.conversationId,
      ),
    shown: (p: { conversationId: string; messageId: string; chars: number; waitMs: number }) =>
      this.emit(EVENTS.messageShown, { messageId: p.messageId, chars: p.chars, waitMs: p.waitMs }, p.conversationId),
    feedback: (p: { conversationId: string; messageId: string; value: 'up' | 'down' }) =>
      this.emit(EVENTS.feedback, { messageId: p.messageId, value: p.value }, p.conversationId),
    inputAbandoned: (p: { conversationId?: string; chars: number; draftMs: number }) =>
      this.emit(EVENTS.inputAbandoned, { chars: p.chars, draftMs: p.draftMs }, p.conversationId),
    handoff: (p: { conversationId: string }) => this.emit(EVENTS.handoffClick, {}, p.conversationId),
  };
}

declare global {
  interface Window {
    keel?: KeelBrowser;
    keelq?: Array<[string, unknown[]]>;
  }
}

(function boot() {
  if (window.keel) return;
  const script = currentScript();
  const key = script?.getAttribute('data-key');
  if (!key) {
    console.warn('[keel] missing data-key on the script tag');
    return;
  }
  const host = script?.getAttribute('data-host') || new URL(script!.src).origin;
  const instance = new KeelBrowser(key, host.replace(/\/$/, ''), script?.getAttribute('data-traffic') ?? null);
  window.keel = instance;
  const queued = window.keelq ?? [];
  window.keelq = [];
  for (const [method, args] of queued) {
    const fn = (instance as unknown as Record<string, unknown>)[method];
    if (typeof fn === 'function') (fn as (...a: unknown[]) => void).apply(instance, args);
  }
  window.dispatchEvent(new Event('keel:ready'));
})();
