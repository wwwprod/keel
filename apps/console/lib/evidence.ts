import { db, json } from './db';
import type { Ev, Msg } from './signals';
import { DEFAULT_TOOLS, TOOL_CATALOG, enabledTools } from './tool-catalog';

/**
 * Stable evidence references for one conversation: M1.. for messages, T1.. for tool calls,
 * B1.. for browser behavior. The reviewer cites these; the page anchors the same ids,
 * so every claim in a diagnosis can be clicked back to the exact message or tool call.
 */
export type RefKind = 'message' | 'tool' | 'behavior';

export interface RefEntry {
  ref: string;
  kind: RefKind;
  /** Row id in messages or events. */
  id: string;
  ts: number;
  turn: number;
}

export interface CaseMessage extends Msg {
  id: string;
  ref: string;
  prompt_version_id: string | null;
}

export interface CaseTool {
  id: string;
  ref: string;
  ts: number;
  turn: number;
  name: string;
  args: unknown;
  ok: boolean;
  result: unknown;
  latencyMs: number;
}

export interface CaseBehavior {
  id: string;
  ref: string;
  ev: Ev;
}

export interface LoadedCase {
  conversationId: string;
  sessionId: string;
  traffic: string;
  userId: string | null;
  messages: CaseMessage[];
  tools: CaseTool[];
  behavior: CaseBehavior[];
  events: Ev[];
  refs: Record<string, RefEntry>;
  promptVersionId: string | null;
  promptContent: string | null;
  enabledTools: string[];
}

export const BEHAVIOR_TYPES = new Set([
  'page.view',
  'chat.open',
  'chat.close',
  'chat.message_sent',
  'chat.copy',
  'chat.link_click',
  'chat.feedback',
  'chat.input_abandoned',
  'chat.handoff_click',
  'click.rage',
  'cart.add',
  'checkout.start',
  'order.placed',
  'page.visibility',
  'page.exit',
]);

export const WRITE_TOOLS = new Set(TOOL_CATALOG.filter((t) => t.writes).map((t) => t.name));

export function loadCase(conversationId: string): LoadedCase | null {
  const d = db();
  const rows = d
    .prepare('SELECT id, role, content, ts, turn, session_id, prompt_version_id FROM messages WHERE conversation_id = ? ORDER BY ts, rowid')
    .all(conversationId) as Array<Msg & { id: string; session_id: string; prompt_version_id: string | null }>;
  if (rows.length === 0) return null;
  const sessionId = rows[0].session_id;
  const session = d.prepare('SELECT traffic, user_id FROM sessions WHERE id = ?').get(sessionId) as { traffic: string; user_id: string | null } | undefined;
  const evRows = d.prepare('SELECT id, type, ts, conversation_id, props FROM events WHERE session_id = ? ORDER BY ts, rowid').all(sessionId) as Array<{
    id: string;
    type: string;
    ts: number;
    conversation_id: string | null;
    props: string;
  }>;
  const refs: Record<string, RefEntry> = {};
  let turn = 0;
  const messages: CaseMessage[] = rows.map((m, i) => {
    if (m.role === 'user') turn++;
    const ref = `M${i + 1}`;
    refs[ref] = { ref, kind: 'message', id: m.id, ts: m.ts, turn };
    return { id: m.id, role: m.role, content: m.content, ts: m.ts, turn, ref, prompt_version_id: m.prompt_version_id };
  });
  const turnAt = (ts: number) => {
    let t = 0;
    for (const m of messages) if (m.role === 'user' && m.ts <= ts) t = m.turn;
    return t;
  };
  const events: Ev[] = [];
  const tools: CaseTool[] = [];
  const behavior: CaseBehavior[] = [];
  // A session can hold several conversations. Browser events with no conversation id belong to this
  // one only inside its window: after the previous conversation ended and before the next one began.
  const own = evRows.filter((e) => e.conversation_id === conversationId).map((e) => e.ts);
  const convStart = Math.min(messages[0].ts, ...own);
  const convEnd = Math.max(messages[messages.length - 1].ts, ...own);
  const prevEnd = Math.max(0, ...evRows.filter((e) => e.conversation_id && e.conversation_id !== conversationId && e.ts < convStart).map((e) => e.ts));
  const nextStart = Math.min(Infinity, ...evRows.filter((e) => e.conversation_id && e.conversation_id !== conversationId && e.ts > convEnd).map((e) => e.ts));
  const windowStart = Math.max(convStart - 2 * 60_000, prevEnd + 1);
  const windowEnd = Math.min(convEnd + 10 * 60_000, nextStart - 1);
  const belongs = (e: { conversation_id: string | null; ts: number }) =>
    e.conversation_id === conversationId || (!e.conversation_id && e.ts >= windowStart && e.ts <= windowEnd);
  for (const e of evRows) {
    const ev: Ev = { type: e.type, ts: e.ts, conversationId: e.conversation_id, props: json<Record<string, unknown>>(e.props, {}) };
    if (belongs(e) || e.type === 'tool.call') events.push(ev);
    if (e.type === 'tool.call' && e.conversation_id === conversationId) {
      const ref = `T${tools.length + 1}`;
      const t = turnAt(e.ts);
      refs[ref] = { ref, kind: 'tool', id: e.id, ts: e.ts, turn: t };
      tools.push({
        id: e.id,
        ref,
        ts: e.ts,
        turn: t,
        name: String(ev.props.name),
        args: ev.props.args,
        ok: ev.props.ok !== false,
        result: ev.props.result ?? ev.props.error,
        latencyMs: Number(ev.props.latencyMs ?? 0),
      });
    } else if (BEHAVIOR_TYPES.has(e.type) && belongs(e)) {
      const ref = `B${behavior.length + 1}`;
      refs[ref] = { ref, kind: 'behavior', id: e.id, ts: e.ts, turn: turnAt(e.ts) };
      behavior.push({ id: e.id, ref, ev });
    }
  }
  const versionId = messages.find((m) => m.prompt_version_id)?.prompt_version_id ?? null;
  const version = versionId
    ? (d.prepare('SELECT content, tools FROM prompt_versions WHERE id = ?').get(versionId) as { content: string; tools: string | null } | undefined)
    : undefined;
  return {
    conversationId,
    sessionId,
    traffic: session?.traffic ?? 'live',
    userId: session?.user_id ?? null,
    messages,
    tools,
    behavior,
    events,
    refs,
    promptVersionId: versionId,
    promptContent: version?.content ?? null,
    enabledTools: version ? enabledTools(json<string[] | null>(version.tools, null)) : DEFAULT_TOOLS,
  };
}

// ---------------------------------------------------------------------------
// Deterministic checks. They never call a model; the diagnosis shows them next to the
// reviewer's claims so a reader can see what is independently verified.

export interface Check {
  id: 'unbacked_action_claim' | 'capability_not_enabled' | 'offered_unavailable_capability' | 'tool_error' | 'no_lookup_for_order';
  ref: string;
  /** Other refs that support the check (e.g. the customer message that asked). */
  related: string[];
  tool: string | null;
  detail: string;
}

const CLAIM =
  /\b(?:I(?:'|’)ve|I have|has been|have been|is now|are now|all set|done)\b[^.!?\n]{0,90}?\b(sent|escalated|forwarded|passed|cancel+ed|skipped|paused|resumed|changed|updated|started|created|submitted|refunded|issued|scheduled|emailed|placed|opened)\b/i;

/** Customer request patterns that need a specific capability. Deterministic, so it can disagree with the model. */
const CAPABILITY_PATTERNS: Array<{ tool: string; need: string; re: RegExp; verb: RegExp }> = [
  {
    tool: 'manage_subscription',
    need: 'Skip, pause, resume or cancel a coffee subscription',
    re: /\b(skip|paus|resum|cancel|stop|hold)\w*\b[^.?!\n]{0,40}\b(subscriptions?|deliver(y|ies)|shipments?|roasts?|beans|coffee)\b|\bsubscriptions?\b[^.?!\n]{0,40}\b(skip|paus|resum|cancel|stop|hold)\w*/i,
    verb: /\b(skip|paus|resum|cancel)\w*/i,
  },
  { tool: 'cancel_order', need: 'Cancel an order before it ships', re: /\bcancel\w*\b[^.?!\n]{0,30}\border\b|\border\b[^.?!\n]{0,30}\bcancel/i, verb: /\bcancel\w*/i },
  {
    tool: 'change_shipping_address',
    need: 'Change the shipping address of an order',
    re: /\b(change|update|correct|fix|new)\b[^.?!\n]{0,30}\b(shipping |delivery )?address\b|\bship (it )?to\b[^.?!\n]{0,20}\binstead\b/i,
    verb: /\b(chang|updat|correct|fix|edit)\w*\b[^.?!\n]{0,30}\baddress/i,
  },
];

const ORDER_NUMBER = /\b#?A1\d{4}\b/i;
/** A sentence that offers or describes doing it: "I can help you pause it", "you can skip it from your settings". */
const AFFIRM =
  /\b(?:I can(?!['’]t|not)|I could|I['’]ll|I will|happy to|you can(?!['’]t|not)|you['’]re able to|you are able to|from (?:your|the)\b[^.?!\n]{0,25}\b(?:settings|account|subscriptions?|page|dashboard)|in your (?:account|settings))/i;
const NEGATED = /\b(?:can['’]t|cannot|can not|unable|not able|don['’]t have|isn['’]t possible|no way to)\b/i;
const HANDOFF = /\b(?:hand (?:this|it|you) (?:off|over)|support team|our team|a teammate|escalat\w*|pass (?:this|it) (?:on|along)|a (?:human|person))\b/i;

const CLAUSE_NEGATION = /\b(?:can['’]t|cannot|can not|couldn['’]t|haven['’]t|hasn['’]t|have not|has not|not yet|isn['’]t|wasn['’]t|won['’]t|unable|(?:if|once|when|after) (?:you|we|it|they))\b/i;

/** The clause in a reply that says an action was taken, ignoring negated or conditional clauses ("I can't confirm a refund has been issued"). */
export function actionClaim(reply: string): string | null {
  for (const s of sentences(reply)) {
    for (const clause of s.split(/,\s*(?:but|and|so)\s+|;\s*|\s+but\s+|\s+—\s+/i)) {
      if (CLAIM.test(clause) && !CLAUSE_NEGATION.test(clause)) return clause.replace(/^[-•*]\s*/, '').trim();
    }
  }
  return null;
}

/** Capabilities a reply offers or describes that the given tool set cannot do. Used for replays too. */
export function falseOffers(reply: string, request: string, enabled: string[]): string[] {
  const on = new Set(enabled);
  return CAPABILITY_PATTERNS.filter((p) => !on.has(p.tool) && unavailableOffers(reply, p.tool, p.re.test(request)).length > 0).map((p) => p.tool);
}

export function sentences(text: string): string[] {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Sentences in an assistant reply that offer a capability the assistant does not have. Negated or handoff sentences don't count. */
export function unavailableOffers(reply: string, tool: string, askedFor: boolean): string[] {
  const p = CAPABILITY_PATTERNS.find((x) => x.tool === tool);
  if (!p) return [];
  return sentences(reply).filter(
    (s) => (askedFor ? p.verb.test(s) : p.re.test(s)) && AFFIRM.test(s) && !NEGATED.test(s) && !HANDOFF.test(s),
  );
}

export function runChecks(c: LoadedCase): Check[] {
  const checks: Check[] = [];
  const enabled = new Set(c.enabledTools);
  const users = c.messages.filter((m) => m.role === 'user');
  for (const m of c.messages) {
    if (m.role === 'user') {
      for (const p of CAPABILITY_PATTERNS) {
        if (p.re.test(m.content) && !enabled.has(p.tool)) {
          checks.push({
            id: 'capability_not_enabled',
            ref: m.ref,
            related: [],
            tool: p.tool,
            detail: `Asked to ${p.need.toLowerCase()}. No enabled tool can do that (${p.tool} is implemented but not enabled for this version).`,
          });
        }
      }
      continue;
    }
    // Assistant message: which tools ran since the customer's last message?
    const prevUser = [...users].reverse().find((u) => u.ts <= m.ts);
    for (const p of CAPABILITY_PATTERNS) {
      if (enabled.has(p.tool)) continue;
      const offers = unavailableOffers(m.content, p.tool, !!prevUser && p.re.test(prevUser.content));
      if (offers.length) {
        checks.push({
          id: 'offered_unavailable_capability',
          ref: m.ref,
          related: prevUser ? [prevUser.ref] : [],
          tool: p.tool,
          detail: `Says “${offers[0].length > 90 ? offers[0].slice(0, 87) + '…' : offers[0]}”, but no enabled tool can ${p.need.charAt(0).toLowerCase() + p.need.slice(1)} and the store has no self-serve page for it.`,
        });
      }
    }
    const turnTools = c.tools.filter((t) => t.ts >= (prevUser?.ts ?? 0) && t.ts <= m.ts + 50);
    const claim = actionClaim(m.content);
    if (claim && !turnTools.some((t) => WRITE_TOOLS.has(t.name) && t.ok)) {
      checks.push({
        id: 'unbacked_action_claim',
        ref: m.ref,
        related: prevUser ? [prevUser.ref] : [],
        tool: null,
        detail: `Says “${claim.length > 90 ? claim.slice(0, 87) + '…' : claim}”, but no tool that changes anything ran in this turn${turnTools.length ? ` (only ${turnTools.map((t) => t.name).join(', ')})` : ''}.`,
      });
    }
    const lookedUpBefore = c.tools.some((t) => (t.name === 'lookup_order' || t.name === 'list_customer_orders') && t.ts <= m.ts + 50);
    if (prevUser && ORDER_NUMBER.test(prevUser.content) && !lookedUpBefore) {
      checks.push({ id: 'no_lookup_for_order', ref: m.ref, related: [prevUser.ref], tool: 'lookup_order', detail: 'The customer gave an order number, but the reply came without any order lookup in this conversation.' });
    }
  }
  for (const t of c.tools) {
    const err = !t.ok || (t.result && typeof t.result === 'object' && 'error' in (t.result as object));
    if (err) checks.push({ id: 'tool_error', ref: t.ref, related: [], tool: t.name, detail: `${t.name} returned an error: ${String((t.result as { error?: string })?.error ?? t.result)}` });
  }
  return checks;
}

function snippet(text: string, at: number) {
  const start = Math.max(0, text.lastIndexOf('\n', at) + 1);
  const s = text.slice(start, start + 90).replace(/\s+/g, ' ').trim();
  return s.length >= 90 ? s.slice(0, 87) + '…' : s;
}
