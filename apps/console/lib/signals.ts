/**
 * Deterministic behavior signals per conversation. These run on every conversation
 * at read time (cheap, no model calls) and are passed to the LLM analyzer as evidence.
 */

export interface Msg {
  role: 'user' | 'assistant';
  content: string;
  ts: number;
  turn: number;
}

export interface Ev {
  type: string;
  ts: number;
  conversationId: string | null;
  props: Record<string, unknown>;
}

export interface ConversationSignals {
  userTurns: number;
  durationMs: number;
  rephrases: number;
  corrections: number;
  handoffRequested: boolean;
  escalated: boolean;
  copies: number;
  linkClicks: number;
  feedbackUp: number;
  feedbackDown: number;
  gratitude: boolean;
  silentExit: boolean;
  inputAbandoned: number;
  rageClicks: number;
  longHesitations: number;
  avgWaitMs: number | null;
  avgTypingMs: number | null;
  postChatActions: string[];
  converted: boolean;
  returnStarted: boolean;
  implicitScore: number;
}

const STOP = new Set(
  'the a an and or but to of for in on at is are was were be been it this that my me i you your we our with can could would should do does did have has had not no yes please just what how when where why which there their them they from about into get got'.split(
    ' ',
  ),
);

export function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9#\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

const CORRECTION =
  /^(no\b|nope|not quite|not really|that'?s not|that is not|that isn'?t|wrong|incorrect|i already|i said|i asked|i just said|as i said|still\b|you didn'?t|didn'?t answer|that doesn'?t|it doesn'?t|but i|actually,? i|i mean\b)|that'?s not what|i already (told|gave|said)|not what i asked|doesn'?t help|not helpful|you keep|again\?|read my/i;
const REPHRASE_MARKER = /\b(i mean|in other words|let me rephrase|to clarify|what i'?m asking)\b/i;
const HANDOFF =
  /\b(real person|human|live agent|an agent|representative|speak (to|with)|talk (to|with) (someone|a person|support)|call me|phone number|supervisor|manager|escalate)\b/i;
const GRATITUDE = /\b(thanks|thank you|thx|perfect|great,? that|that helps|got it|awesome|appreciate)\b/i;

const POSITIVE_ACTIONS = new Set(['cart.add', 'checkout.start', 'order.placed']);

export function computeSignals(messages: Msg[], events: Ev[], conversationId: string): ConversationSignals {
  const msgs = [...messages].sort((a, b) => a.ts - b.ts);
  const users = msgs.filter((m) => m.role === 'user');
  const first = msgs[0]?.ts ?? 0;
  const lastMsg = msgs[msgs.length - 1];

  let rephrases = 0;
  let corrections = 0;
  for (let i = 0; i < users.length; i++) {
    const text = users[i].content.trim();
    if (i > 0 && CORRECTION.test(text)) corrections++;
    if (i > 0) {
      const sim = jaccard(tokens(users[i - 1].content), tokens(text));
      if (sim >= 0.45 || REPHRASE_MARKER.test(text)) rephrases++;
    }
  }

  const sessionEvents = [...events].sort((a, b) => a.ts - b.ts);
  const convEvents = sessionEvents.filter((e) => e.conversationId === conversationId);
  const after = sessionEvents.filter((e) => e.ts >= first);

  const count = (type: string, list = convEvents) => list.filter((e) => e.type === type).length;
  const copies = count('chat.copy');
  const linkClicks = count('chat.link_click');
  const feedbackUp = convEvents.filter((e) => e.type === 'chat.feedback' && e.props.value === 'up').length;
  const feedbackDown = convEvents.filter((e) => e.type === 'chat.feedback' && e.props.value === 'down').length;
  const inputAbandoned = count('chat.input_abandoned');
  const rageClicks = count('click.rage', after);
  const handoffClick = count('chat.handoff_click') > 0;
  const escalated = convEvents.some((e) => e.type === 'tool.call' && e.props.name === 'escalate_to_human' && e.props.ok !== false);
  const handoffRequested = handoffClick || users.some((u) => HANDOFF.test(u.content));
  const returnStarted = convEvents.some(
    (e) => e.type === 'tool.call' && e.props.name === 'start_return' && e.props.ok !== false,
  );

  const shown = convEvents.filter((e) => e.type === 'chat.message_shown');
  const sent = convEvents.filter((e) => e.type === 'chat.message_sent');
  const waits = shown.map((e) => Number(e.props.waitMs)).filter((n) => Number.isFinite(n));
  const typing = sent.map((e) => Number(e.props.typingMs)).filter((n) => Number.isFinite(n) && n > 0);
  let longHesitations = 0;
  for (const s of shown) {
    const next = sent.find((x) => x.ts > s.ts);
    if (next && next.ts - s.ts - Number(next.props.typingMs ?? 0) > 45_000) longHesitations++;
  }

  const postChatActions = Array.from(
    new Set(after.filter((e) => POSITIVE_ACTIONS.has(e.type)).map((e) => e.type)),
  );
  if (returnStarted) postChatActions.push('return.started');
  const converted = after.some((e) => e.type === 'cart.add' || e.type === 'order.placed');

  const lastUser = users[users.length - 1];
  const gratitude = !!lastUser && GRATITUDE.test(lastUser.content);

  // Silent exit: the visitor left without acting on the last reply, while the assistant was
  // waiting on them (it asked a question) or after friction. Leaving after a plain answer is neutral.
  let silentExit = false;
  if (lastMsg?.role === 'assistant') {
    const reacted = sessionEvents.some(
      (e) =>
        e.ts > lastMsg.ts &&
        (POSITIVE_ACTIONS.has(e.type) ||
          (e.conversationId === conversationId && ['chat.copy', 'chat.link_click', 'chat.feedback'].includes(e.type))),
    );
    const left = sessionEvents.some(
      (e) => e.ts > lastMsg.ts && (e.type === 'session.end' || e.type === 'page.exit' || e.type === 'chat.close' || (e.type === 'page.visibility' && e.props.state === 'hidden')),
    );
    const awaiting = /\?\s*$/.test(lastMsg.content.trim()) || /\?\s*\n/.test(lastMsg.content.slice(-200));
    const friction = rephrases + corrections > 0 || handoffRequested;
    silentExit = left && !reacted && !gratitude && (awaiting || friction);
  }

  const lastTs = Math.max(lastMsg?.ts ?? 0, ...convEvents.map((e) => e.ts));
  const signals: Omit<ConversationSignals, 'implicitScore'> = {
    userTurns: users.length,
    durationMs: Math.max(0, lastTs - first),
    rephrases,
    corrections,
    handoffRequested,
    escalated,
    copies,
    linkClicks,
    feedbackUp,
    feedbackDown,
    gratitude,
    silentExit,
    inputAbandoned,
    rageClicks,
    longHesitations,
    avgWaitMs: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null,
    avgTypingMs: typing.length ? Math.round(typing.reduce((a, b) => a + b, 0) / typing.length) : null,
    postChatActions,
    converted,
    returnStarted,
  };
  return { ...signals, implicitScore: implicitScore(signals) };
}

/** 0-100 heuristic satisfaction from behavior alone. Calibrated against LLM judgments on the Insights page. */
export function implicitScore(s: Omit<ConversationSignals, 'implicitScore'>): number {
  let score = 68;
  score -= Math.min(3, s.rephrases) * 10;
  score -= Math.min(3, s.corrections) * 9;
  if (s.handoffRequested) score -= 18;
  if (s.silentExit) score -= 14;
  score -= Math.min(2, s.inputAbandoned) * 5;
  score -= Math.min(2, s.rageClicks) * 6;
  score -= Math.min(2, s.longHesitations) * 4;
  if (s.gratitude) score += 12;
  if (s.copies + s.linkClicks > 0) score += 8;
  if (s.converted || s.returnStarted) score += 12;
  score += s.feedbackUp * 8 - s.feedbackDown * 20;
  return Math.max(0, Math.min(100, Math.round(score)));
}
