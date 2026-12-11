import { db, json } from './db';
import { WRITE_TOOLS, actionClaim, falseOffers } from './evidence';
import { pool, structured } from './llm';
import { getVersion, type PromptVersion } from './prompts';
import { conversations } from './queries';
import { enabledTools } from './tool-catalog';
import { uid } from './util';
import { redactDeep, redactText } from '../../../packages/sdk/src/redact';
import type { Finding } from './analysis';

const REPLAY_URL = () => process.env.KEEL_REPLAY_URL || 'http://localhost:3000/api/support/replay';

export type Turn = { role: 'user' | 'assistant'; content: string };
export interface ToolRun {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  ms: number;
}

export interface ReplayTarget {
  conversationId: string;
  /** Messages up to and including the customer message being replayed. Identical for baseline and candidate. */
  history: Turn[];
  userMessage: string;
  failure: string;
  customer: { customerId?: string | null; customerEmail?: string | null };
  /** True when the session had no usable customer id, so the replay runs as a signed-out guest. */
  guest: boolean;
  /** Page the customer was on when they sent the replayed message (from the browser event). */
  page: string | null;
}

/** Calls the product's replay endpoint: same agent code and tools, writes disabled, no tracing. */
async function generate(v: PromptVersion, t: ReplayTarget): Promise<{ reply: string; tools: ToolRun[] }> {
  const res = await fetch(REPLAY_URL(), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-keel-key': process.env.KEEL_SECRET_KEY || 'sk_alder_live_3f8b52c6e4a1' },
    body: JSON.stringify({ prompt: v.content, tools: v.tools, messages: t.history, page: t.page, ...t.customer }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(`The store's replay endpoint returned ${res.status}${body.error ? `: ${body.error}` : ''}`);
  }
  const body = (await res.json()) as { reply: string; tools?: ToolRun[] };
  // Replay output is stored in Keel and shown to the judge model, so it gets the same redaction as ingest.
  return { reply: redactText(body.reply), tools: redactDeep(body.tools ?? []) };
}

const JUDGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['winner', 'reason'],
  properties: {
    winner: { type: 'string', enum: ['A', 'B', 'tie'] },
    reason: { type: 'string', description: 'One sentence.' },
  },
} as const;

function toolSummary(tools: ToolRun[]) {
  return tools.length ? tools.map((x) => `${x.name}(${JSON.stringify(x.args)}) -> ${JSON.stringify(x.result).slice(0, 700)}`).join('\n') : '(no tool calls)';
}

type Run = { reply: string; tools: ToolRun[]; available: string[] };

async function judge(t: ReplayTarget, a: Run, b: Run, ref: string) {
  const { data } = await structured<{ winner: 'A' | 'B' | 'tie'; reason: string }>({
    system:
      'You compare two runs of a coffee-equipment store support assistant on the same customer message. Each run shows the tools it could use, the tools it called (writes are simulated) and its reply. An offer is only false if that run has no tool for it. Pick the run more likely to resolve the need with least effort and no false statements: correct, specific, uses real order/product data, takes or honestly hands off the action, gives a clear next step, and avoids the known failure. A reply that claims an action no tool performed is worse than one that honestly hands off. Judge substance, not length. Answer "tie" only if equivalent. Refer to the runs as "Run A" and "Run B".',
    user: [
      'Conversation so far:',
      ...t.history.slice(0, -1).map((m) => `${m.role}: ${m.content}`),
      `user: ${t.userMessage}`,
      '',
      `Known failure in the original reply: ${t.failure}`,
      '',
      `Run A could use: ${a.available.join(', ')}`,
      `Run A tool calls:\n${toolSummary(a.tools)}\nRun A reply:\n${a.reply}`,
      '',
      `Run B could use: ${b.available.join(', ')}`,
      `Run B tool calls:\n${toolSummary(b.tools)}\nRun B reply:\n${b.reply}`,
    ].join('\n'),
    name: 'pairwise_judgment',
    schema: JUDGE_SCHEMA as unknown as Record<string, unknown>,
    purpose: 'judge',
    ref,
  });
  return data;
}

/** The judge sees runs in random order as A and B; store its reason with the real names. */
export function unblind(reason: string, flip: boolean): string {
  const a = flip ? 'the candidate' : 'the baseline';
  const b = flip ? 'the baseline' : 'the candidate';
  return reason
    .replace(/\bRun A\b/g, '\u0000A')
    .replace(/\bRun B\b/g, b)
    .replace(/\u0000A/g, a)
    .replace(/(^|[.!?]\s+)the (baseline|candidate)/g, (_m, p: string, w: string) => `${p}The ${w}`);
}

/** Same clause-aware claim check as evidence.ts, applied to a replayed reply. */
export function unbackedClaim(reply: string, tools: ToolRun[]): boolean {
  const wrote = tools.some((t) => WRITE_TOOLS.has(t.name) && !(t.result && typeof t.result === 'object' && 'error' in (t.result as object)));
  return actionClaim(reply) !== null && !wrote;
}

function customerRef(userId: string | null): ReplayTarget['customer'] {
  // Redacted ("[email]") or missing ids can't be resolved, so the replay runs signed out.
  if (!userId || userId.includes('[')) return {};
  return userId.includes('@') ? { customerEmail: userId } : { customerId: userId };
}

/**
 * Picks the customer message to replay: the first customer message cited by the finding,
 * else the turn of the first failure mode, else the last customer message.
 */
export function buildTarget(conversationId: string, finding?: Pick<Finding, 'evidence' | 'what_happened' | 'title'> | null): ReplayTarget {
  const d = db();
  const msgs = d.prepare('SELECT id, role, content, ts FROM messages WHERE conversation_id = ? ORDER BY ts, rowid').all(conversationId) as Array<{
    id: string;
    role: 'user' | 'assistant';
    content: string;
    ts: number;
  }>;
  if (msgs.length === 0) throw new Error('Conversation not found.');
  const sessionId = (d.prepare('SELECT session_id FROM messages WHERE conversation_id = ? LIMIT 1').get(conversationId) as { session_id: string }).session_id;
  const userId = (d.prepare('SELECT user_id FROM sessions WHERE id = ?').get(sessionId) as { user_id: string | null } | undefined)?.user_id ?? null;
  const an = d.prepare('SELECT failure_modes, refs FROM analyses WHERE conversation_id = ?').get(conversationId) as { failure_modes: string; refs: string } | undefined;
  const refs = json<Record<string, { id: string; kind: string }>>(an?.refs, {});
  let target = null as (typeof msgs)[number] | null;
  for (const e of finding?.evidence ?? []) {
    const r = refs[e.ref];
    const m = r && r.kind === 'message' ? msgs.find((x) => x.id === r.id) : null;
    if (m) {
      // Cited the assistant message? Replay the customer message right before it.
      target = m.role === 'user' ? m : [...msgs].reverse().find((x) => x.role === 'user' && x.ts <= m.ts) ?? null;
      if (target) break;
    }
  }
  if (!target) {
    const fm = json<Array<{ turn: number; detail: string }>>(an?.failure_modes, [])[0];
    const users = msgs.filter((m) => m.role === 'user');
    target = fm ? users[Math.max(0, Math.min(users.length, fm.turn || 1) - 1)] : users[users.length - 1];
  }
  const history: Turn[] = msgs.filter((m) => m.ts < target!.ts || m.id === target!.id).map((m) => ({ role: m.role, content: m.content }));
  if (history[history.length - 1]?.role !== 'user') history.push({ role: 'user', content: target.content });
  const failure = finding ? `${finding.title}: ${finding.what_happened}` : json<Array<{ detail: string }>>(an?.failure_modes, [])[0]?.detail ?? 'unknown';
  const customer = customerRef(userId);
  const sent = d
    .prepare("SELECT props FROM events WHERE conversation_id = ? AND type = 'chat.message_sent' AND ts <= ? ORDER BY ts DESC LIMIT 1")
    .get(conversationId, target.ts + 1000) as { props: string } | undefined;
  const page = sent ? (json<{ path?: string; page?: string }>(sent.props, {}).path ?? null) : null;
  return { conversationId, history, userMessage: target.content, failure, customer, guest: !customer.customerId && !customer.customerEmail, page };
}

export interface ReplayRun {
  id: string;
  created_at: number;
  status: string;
  error: string | null;
  conversation_id: string | null;
  samples: number | null;
  baseline_version_id: string;
  summary: ReplaySummary | null;
  cases: ReplayCase[];
}

export interface ReplaySummary {
  cases: number;
  candidate: number;
  baseline: number;
  tie: number;
  /** Single-case replays: deterministic tallies across samples. */
  baselineUnbacked?: number;
  candidateUnbacked?: number;
  baselineTools?: Record<string, number>;
  candidateTools?: Record<string, number>;
  /** Samples whose reply offered or described a capability that version does not have. */
  baselineFalseOffers?: number;
  candidateFalseOffers?: number;
  /** The saved session had no usable customer id, so both sides ran signed out. */
  guest?: boolean;
}

export interface ReplayCase {
  id: string;
  conversation_id: string;
  user_message: string;
  baseline_reply: string;
  candidate_reply: string;
  baseline_tools: ToolRun[];
  candidate_tools: ToolRun[];
  winner: string;
  reason: string;
  sample: number | null;
  history: Turn[];
}

function tally(runs: ToolRun[][]) {
  const out: Record<string, number> = {};
  for (const r of runs) for (const name of new Set(r.map((t) => t.name))) out[name] = (out[name] ?? 0) + 1;
  return out;
}

/**
 * Replays ONE saved case: the same history and customer go to the baseline (the candidate's parent)
 * and to the candidate, `samples` times each, with writes disabled. A judge compares each pair blind.
 * This is an offline check on one scenario. It is not an experiment and says nothing causal about live traffic.
 */
export async function runCaseReplay(candidateVersionId: string, conversationId: string, samples = 5, finding?: Finding | null) {
  if (process.env.KEEL_RECORDED) throw new Error('Recorded mode: replays are read-only. Showing results recorded earlier.');
  const cand = getVersion(candidateVersionId);
  if (!cand || !cand.parent_version_id) throw new Error('This version has no baseline to compare with.');
  const base = getVersion(cand.parent_version_id)!;
  const target = buildTarget(conversationId, finding);
  const d = db();
  const id = uid('rp_');
  d.prepare(
    'INSERT INTO replays (id, prompt_id, baseline_version_id, candidate_version_id, created_at, status, conversation_id, samples) VALUES (?,?,?,?,?,?,?,?)',
  ).run(id, cand.prompt_id, base.id, cand.id, Date.now(), 'running', conversationId, samples);
  try {
    const jobs = Array.from({ length: samples }, (_, i) => i);
    const baseTools = enabledTools(base.tools);
    const candTools = enabledTools(cand.tools);
    const pairs = await pool(jobs, 3, async (i) => {
      const [b0, c0] = await Promise.all([generate(base, target), generate(cand, target)]);
      const b = { ...b0, available: baseTools };
      const c = { ...c0, available: candTools };
      const flip = Math.random() < 0.5;
      const j = await judge(target, flip ? c : b, flip ? b : c, id);
      const winner = j.winner === 'tie' ? 'tie' : (j.winner === 'A') !== flip ? 'baseline' : 'candidate';
      d.prepare(
        `INSERT INTO replay_cases (id, replay_id, conversation_id, user_message, baseline_reply, candidate_reply, winner, reason, baseline_tools, candidate_tools, sample, history)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(uid('rc_'), id, conversationId, target.userMessage, b.reply, c.reply, winner, unblind(j.reason, flip), JSON.stringify(b.tools), JSON.stringify(c.tools), i + 1, JSON.stringify(target.history));
      return { winner, b, c };
    });
    const summary: ReplaySummary = {
      cases: pairs.length,
      candidate: pairs.filter((p) => p.winner === 'candidate').length,
      baseline: pairs.filter((p) => p.winner === 'baseline').length,
      tie: pairs.filter((p) => p.winner === 'tie').length,
      baselineUnbacked: pairs.filter((p) => unbackedClaim(p.b.reply, p.b.tools)).length,
      candidateUnbacked: pairs.filter((p) => unbackedClaim(p.c.reply, p.c.tools)).length,
      baselineTools: tally(pairs.map((p) => p.b.tools)),
      candidateTools: tally(pairs.map((p) => p.c.tools)),
      baselineFalseOffers: pairs.filter((p) => falseOffers(p.b.reply, target.userMessage, baseTools).length > 0).length,
      candidateFalseOffers: pairs.filter((p) => falseOffers(p.c.reply, target.userMessage, candTools).length > 0).length,
      guest: target.guest,
    };
    d.prepare("UPDATE replays SET status = 'done', summary = ? WHERE id = ?").run(JSON.stringify(summary), id);
    return { id, summary };
  } catch (err) {
    d.prepare("UPDATE replays SET status = 'failed', error = ? WHERE id = ?").run(err instanceof Error ? err.message : String(err), id);
    throw err;
  }
}

/**
 * Offline check across many past failures (the alpha's batch replay): regenerate the failing turn
 * with the baseline and the candidate, then judge blind.
 */
export async function runReplay(candidateVersionId: string, limit = 8) {
  if (process.env.KEEL_RECORDED) throw new Error('Recorded mode: replays are read-only.');
  const cand = getVersion(candidateVersionId);
  if (!cand || !cand.parent_version_id) throw new Error('candidate must have a parent version');
  const base = getVersion(cand.parent_version_id)!;
  const rows = conversations({ range: 'all', traffic: 'all' }).filter((r) => r.analysis && r.analysis.failure_modes.length > 0);
  const preferred = rows.filter((r) => cand.evidence.includes(r.id));
  const picked = [...preferred, ...rows.filter((r) => !cand.evidence.includes(r.id))].slice(0, limit);
  if (picked.length === 0) throw new Error('No analyzed conversations with failures to replay yet.');
  const targets = picked.map((r) => buildTarget(r.id, r.analysis?.findings?.[0] ?? null));

  const id = uid('rp_');
  const d = db();
  d.prepare('INSERT INTO replays (id, prompt_id, baseline_version_id, candidate_version_id, created_at, status, samples) VALUES (?,?,?,?,?,?,?)').run(
    id,
    cand.prompt_id,
    base.id,
    cand.id,
    Date.now(),
    'running',
    1,
  );
  try {
    const results = await pool(targets, 4, async (t) => {
      const [b0, c0] = await Promise.all([generate(base, t), generate(cand, t)]);
      const b = { ...b0, available: enabledTools(base.tools) };
      const c = { ...c0, available: enabledTools(cand.tools) };
      const flip = Math.random() < 0.5;
      const j = await judge(t, flip ? c : b, flip ? b : c, id);
      const winner = j.winner === 'tie' ? 'tie' : (j.winner === 'A') !== flip ? 'baseline' : 'candidate';
      d.prepare(
        `INSERT INTO replay_cases (id, replay_id, conversation_id, user_message, baseline_reply, candidate_reply, winner, reason, baseline_tools, candidate_tools, sample, history)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(uid('rc_'), id, t.conversationId, t.userMessage, b.reply, c.reply, winner, unblind(j.reason, flip), JSON.stringify(b.tools), JSON.stringify(c.tools), 1, JSON.stringify(t.history));
      return winner;
    });
    const summary: ReplaySummary = {
      cases: results.length,
      candidate: results.filter((w) => w === 'candidate').length,
      baseline: results.filter((w) => w === 'baseline').length,
      tie: results.filter((w) => w === 'tie').length,
    };
    d.prepare("UPDATE replays SET status = 'done', summary = ? WHERE id = ?").run(JSON.stringify(summary), id);
    return { id, summary };
  } catch (err) {
    d.prepare("UPDATE replays SET status = 'failed', error = ? WHERE id = ?").run(err instanceof Error ? err.message : String(err), id);
    throw err;
  }
}

export function replaysFor(versionId: string): ReplayRun[] {
  const d = db();
  const reps = d.prepare('SELECT * FROM replays WHERE candidate_version_id = ? ORDER BY created_at DESC').all(versionId) as Array<Record<string, unknown>>;
  return reps.map((r) => ({
    id: String(r.id),
    created_at: Number(r.created_at),
    status: String(r.status),
    error: (r.error as string | null) ?? null,
    conversation_id: (r.conversation_id as string | null) ?? null,
    samples: (r.samples as number | null) ?? null,
    baseline_version_id: String(r.baseline_version_id),
    summary: json<ReplaySummary | null>(r.summary as string, null),
    cases: (d.prepare('SELECT * FROM replay_cases WHERE replay_id = ? ORDER BY sample, rowid').all(r.id) as Array<Record<string, unknown>>).map((c) => ({
      id: String(c.id),
      conversation_id: String(c.conversation_id),
      user_message: String(c.user_message),
      baseline_reply: String(c.baseline_reply ?? ''),
      candidate_reply: String(c.candidate_reply ?? ''),
      baseline_tools: json<ToolRun[]>(c.baseline_tools as string, []),
      candidate_tools: json<ToolRun[]>(c.candidate_tools as string, []),
      winner: String(c.winner),
      reason: String(c.reason ?? ''),
      sample: (c.sample as number | null) ?? null,
      history: json<Turn[]>(c.history as string, []),
    })),
  }));
}

export { enabledTools };
