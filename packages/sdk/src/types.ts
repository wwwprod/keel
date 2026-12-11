/**
 * Wire format shared by the browser snippet, the server SDK and the console ingest API.
 * Keep this file dependency-free: it is bundled into the browser snippet.
 */

export type EventSource = 'browser' | 'server';

export interface KeelEvent {
  /** Client-generated id, used for idempotent ingest. */
  id: string;
  /** Dotted event name, e.g. `chat.message_sent`, `llm.call`. */
  type: string;
  /** Epoch milliseconds when the event happened (client clock). */
  ts: number;
  sessionId: string;
  conversationId?: string;
  anonymousId?: string;
  userId?: string;
  source: EventSource;
  props?: Record<string, unknown>;
}

export interface IngestBatch {
  sentAt: number;
  events: KeelEvent[];
}

export interface ResolvedPrompt {
  slug: string;
  versionId: string;
  version: number;
  content: string;
  model: string;
  experimentId: string | null;
  variant: 'control' | 'treatment' | null;
  /** Tools this version enables. null means the product's default tool set. */
  tools?: string[] | null;
}

/** Event names emitted by the SDKs. Custom events are allowed too. */
export const EVENTS = {
  sessionStart: 'session.start',
  pageExit: 'page.exit',
  pageView: 'page.view',
  click: 'click',
  rageClick: 'click.rage',
  scrollDepth: 'scroll.depth',
  visibility: 'page.visibility',
  identify: 'identify',
  chatOpen: 'chat.open',
  chatClose: 'chat.close',
  messageSent: 'chat.message_sent',
  messageShown: 'chat.message_shown',
  copy: 'chat.copy',
  linkClick: 'chat.link_click',
  feedback: 'chat.feedback',
  inputAbandoned: 'chat.input_abandoned',
  suggestionClick: 'chat.suggestion_click',
  handoffClick: 'chat.handoff_click',
  cartAdd: 'cart.add',
  checkoutStart: 'checkout.start',
  orderPlaced: 'order.placed',
  // server-side
  message: 'message',
  llmCall: 'llm.call',
  toolCall: 'tool.call',
  promptExposure: 'prompt.exposure',
} as const;

export function uid(prefix = ''): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  if (g.crypto?.randomUUID) return prefix + g.crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  let s = '';
  for (let i = 0; i < 20; i++) s += Math.floor(Math.random() * 36).toString(36);
  return prefix + s;
}
