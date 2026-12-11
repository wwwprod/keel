'use client';

/**
 * Thin wrapper over the Keel browser snippet. Calls made before the snippet
 * loads are queued and replayed by the snippet on boot.
 */
type KeelWindow = Window & {
  keel?: {
    track: (type: string, props?: Record<string, unknown>, conversationId?: string) => void;
    getSessionId: () => string;
    identify: (id: string, traits?: Record<string, unknown>) => void;
    chat: Record<string, (p?: Record<string, unknown>, c?: string) => void>;
  };
  keelq?: Array<[string, unknown[]]>;
};

const w = () => (typeof window === 'undefined' ? null : (window as KeelWindow));

export function track(type: string, props: Record<string, unknown> = {}, conversationId?: string) {
  const win = w();
  if (!win) return;
  if (win.keel) win.keel.track(type, props, conversationId);
  else (win.keelq ??= []).push(['track', [type, props, conversationId]]);
}

export function chat(method: string, payload: Record<string, unknown> = {}, conversationId?: string) {
  const win = w();
  if (!win) return;
  if (win.keel) win.keel.chat[method]?.(payload, conversationId);
  else (win.keelq ??= []).push(['track', [`chat.${method}`, payload, conversationId]]);
}

export function identify(id: string, traits: Record<string, unknown> = {}) {
  const win = w();
  if (!win) return;
  if (win.keel) win.keel.identify(id, traits);
  else (win.keelq ??= []).push(['identify', [id, traits]]);
}

/** Waits briefly for the snippet so the chat request carries the right session. */
export async function sessionId(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const k = w()?.keel;
    if (k) return k.getSessionId();
    await new Promise((r) => setTimeout(r, 100));
  }
  let local = sessionStorage.getItem('alder_sid');
  if (!local) {
    local = `se_local_${Math.random().toString(36).slice(2, 12)}`;
    sessionStorage.setItem('alder_sid', local);
  }
  return local;
}
