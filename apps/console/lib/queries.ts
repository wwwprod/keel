import { db, json, PROJECT_ID } from './db';
import { computeSignals, type ConversationSignals, type Ev, type Msg } from './signals';
import { percentile } from './stats';
import type { Finding } from './analysis';
import type { Check, RefEntry } from './evidence';

export type Range = '24h' | '7d' | '30d' | 'all';
export type Traffic = 'all' | 'live' | 'simulated' | 'seeded' | 'recorded';

export interface Filters {
  range: Range;
  traffic: Traffic;
}

export function parseFilters(sp: Record<string, string | string[] | undefined>): Filters {
  const r = String(sp.range ?? '7d');
  const t = String(sp.traffic ?? 'all');
  return {
    range: (['24h', '7d', '30d', 'all'].includes(r) ? r : '7d') as Range,
    traffic: (['all', 'live', 'simulated', 'seeded', 'recorded'].includes(t) ? t : 'all') as Traffic,
  };
}

export function rangeStart(range: Range): number {
  const h = 3600_000;
  if (range === '24h') return Date.now() - 24 * h;
  if (range === '7d') return Date.now() - 7 * 24 * h;
  if (range === '30d') return Date.now() - 30 * 24 * h;
  return 0;
}

export interface FailureMode {
  code: string;
  detail: string;
  turn: number;
}
export interface SignalNote {
  signal: string;
  evidence: string;
  turn: number;
}

export interface Analysis {
  intent: string;
  outcome: string;
  satisfaction: number;
  effort: string;
  root_cause: string;
  summary: string;
  behavior_read: string;
  prompt_fix: string | null;
  confidence: number;
  signals: SignalNote[];
  failure_modes: FailureMode[];
  model: string;
  created_at: number;
  findings: Finding[];
  checks: Check[];
  refs: Record<string, RefEntry>;
  trigger: string | null;
  cost_usd: number | null;
}

export interface ConversationRow {
  id: string;
  sessionId: string;
  traffic: string;
  startedAt: number;
  endedAt: number;
  firstMessage: string;
  messages: Msg[];
  variant: string | null;
  experimentId: string | null;
  promptVersionId: string | null;
  promptVersion: number | null;
  model: string | null;
  llmCalls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  avgLatencyMs: number;
  latencies: number[];
  errors: number;
  toolCalls: string[];
  signals: ConversationSignals;
  analysis: Analysis | null;
}

type Cache = { key: string; at: number; rows: ConversationRow[] };
let cache: Cache | null = null;

export function invalidate() {
  cache = null;
}

/** Every conversation in range with transcript, cost, signals and LLM analysis joined. */
export function conversations(f: Filters): ConversationRow[] {
  const key = `${f.range}:${f.traffic}`;
  const d = db();
  const stamp = (d.prepare('SELECT COUNT(*) c, MAX(received_at) m FROM events').get() as { c: number; m: number | null });
  const aStamp = d.prepare('SELECT COUNT(*) c, MAX(created_at) m FROM analyses').get() as { c: number; m: number | null };
  const fullKey = `${key}:${stamp.c}:${stamp.m}:${aStamp.c}:${aStamp.m}`;
  if (cache && cache.key === fullKey && Date.now() - cache.at < 10_000) return cache.rows;

  const since = rangeStart(f.range);
  const trafficClause = f.traffic === 'all' ? '' : 'AND s.traffic = @traffic';
  const convs = d
    .prepare(
      `SELECT m.conversation_id id, m.session_id sid, s.traffic traffic, MIN(m.ts) started, MAX(m.ts) ended
       FROM messages m JOIN sessions s ON s.id = m.session_id
       WHERE s.project_id = @project AND m.ts >= @since ${trafficClause}
       GROUP BY m.conversation_id ORDER BY started DESC`,
    )
    .all({ project: PROJECT_ID, since, traffic: f.traffic }) as Array<{ id: string; sid: string; traffic: string; started: number; ended: number }>;

  if (convs.length === 0) {
    cache = { key: fullKey, at: Date.now(), rows: [] };
    return [];
  }

  const sids = Array.from(new Set(convs.map((c) => c.sid)));
  const ids = convs.map((c) => c.id);
  const inList = (n: number) => Array.from({ length: n }, () => '?').join(',');

  const msgRows = d
    .prepare(`SELECT conversation_id, role, content, ts, turn, prompt_version_id, experiment_id, variant FROM messages WHERE conversation_id IN (${inList(ids.length)}) ORDER BY ts`)
    .all(...ids) as Array<{ conversation_id: string; role: 'user' | 'assistant'; content: string; ts: number; turn: number; prompt_version_id: string | null; experiment_id: string | null; variant: string | null }>;
  const evRows = d
    .prepare(`SELECT session_id, conversation_id, type, ts, props FROM events WHERE session_id IN (${inList(sids.length)}) ORDER BY ts`)
    .all(...sids) as Array<{ session_id: string; conversation_id: string | null; type: string; ts: number; props: string }>;
  const callRows = d
    .prepare(`SELECT conversation_id, model, latency_ms, input_tokens, output_tokens, cost_usd, ok, tool_calls FROM llm_calls WHERE conversation_id IN (${inList(ids.length)})`)
    .all(...ids) as Array<{ conversation_id: string; model: string; latency_ms: number; input_tokens: number | null; output_tokens: number | null; cost_usd: number | null; ok: number; tool_calls: string }>;
  const anRows = d
    .prepare(`SELECT * FROM analyses WHERE conversation_id IN (${inList(ids.length)})`)
    .all(...ids) as Array<Record<string, unknown>>;
  const versions = new Map(
    (d.prepare('SELECT id, version FROM prompt_versions').all() as Array<{ id: string; version: number }>).map((v) => [v.id, v.version]),
  );

  const msgsBy = group(msgRows, (r) => r.conversation_id);
  const evBy = group(evRows, (r) => r.session_id);
  const callsBy = group(callRows, (r) => r.conversation_id);
  const anBy = new Map(anRows.map((a) => [String(a.conversation_id), a]));

  const rows: ConversationRow[] = convs.map((c) => {
    const ms = (msgsBy.get(c.id) ?? []).map((m) => ({ role: m.role, content: m.content, ts: m.ts, turn: m.turn }));
    const first = msgsBy.get(c.id)?.[0];
    const evs: Ev[] = (evBy.get(c.sid) ?? []).map((e) => ({ type: e.type, ts: e.ts, conversationId: e.conversation_id, props: json(e.props, {}) }));
    const calls = callsBy.get(c.id) ?? [];
    const tools = evs.filter((e) => e.type === 'tool.call' && e.conversationId === c.id).map((e) => String(e.props.name));
    const a = anBy.get(c.id);
    return {
      id: c.id,
      sessionId: c.sid,
      traffic: c.traffic,
      startedAt: c.started,
      endedAt: Math.max(c.ended, ...evs.filter((e) => e.conversationId === c.id).map((e) => e.ts)),
      firstMessage: ms.find((m) => m.role === 'user')?.content ?? '',
      messages: ms,
      variant: first?.variant ?? null,
      experimentId: first?.experiment_id ?? null,
      promptVersionId: first?.prompt_version_id ?? null,
      promptVersion: first?.prompt_version_id ? versions.get(first.prompt_version_id) ?? null : null,
      model: calls[0]?.model ?? null,
      llmCalls: calls.length,
      inputTokens: sum(calls.map((x) => x.input_tokens ?? 0)),
      outputTokens: sum(calls.map((x) => x.output_tokens ?? 0)),
      costUsd: sum(calls.map((x) => x.cost_usd ?? 0)),
      avgLatencyMs: calls.length ? Math.round(sum(calls.map((x) => x.latency_ms)) / calls.length) : 0,
      latencies: calls.map((x) => x.latency_ms),
      errors: calls.filter((x) => !x.ok).length,
      toolCalls: tools,
      signals: computeSignals(ms, evs, c.id),
      analysis: a ? toAnalysis(a) : null,
    };
  });
  cache = { key: fullKey, at: Date.now(), rows };
  return rows;
}

export function toAnalysis(a: Record<string, unknown>): Analysis {
  return {
    intent: String(a.intent),
    outcome: String(a.outcome),
    satisfaction: Number(a.satisfaction),
    effort: String(a.effort),
    root_cause: String(a.root_cause),
    summary: String(a.summary),
    behavior_read: String(a.behavior_read),
    prompt_fix: (a.prompt_fix as string | null) || null,
    confidence: Number(a.confidence),
    signals: json(a.signals as string, []),
    failure_modes: json(a.failure_modes as string, []),
    model: String(a.model),
    created_at: Number(a.created_at),
    findings: json(a.findings as string, []),
    checks: json(a.checks as string, []),
    refs: json(a.refs as string, {}),
    trigger: (a.trigger as string | null) ?? null,
    cost_usd: (a.cost_usd as number | null) ?? null,
  };
}

function group<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const arr = m.get(k);
    if (arr) arr.push(r);
    else m.set(k, [r]);
  }
  return m;
}

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);

export function isResolved(r: ConversationRow): boolean {
  return r.analysis?.outcome === 'resolved';
}

export interface Kpis {
  conversations: number;
  sessions: number;
  analyzed: number;
  resolutionRate: number | null;
  satisfaction: number | null;
  implicitScore: number | null;
  handoffRate: number;
  rephraseRate: number;
  silentExitRate: number;
  conversionRate: number;
  costPerConversation: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  totalCost: number;
}

export function kpis(rows: ConversationRow[]): Kpis {
  const analyzed = rows.filter((r) => r.analysis);
  const n = rows.length || 1;
  const lat = rows.flatMap((r) => r.latencies);
  return {
    conversations: rows.length,
    sessions: new Set(rows.map((r) => r.sessionId)).size,
    analyzed: analyzed.length,
    resolutionRate: analyzed.length ? analyzed.filter(isResolved).length / analyzed.length : null,
    satisfaction: analyzed.length ? mean(analyzed.map((r) => r.analysis!.satisfaction)) : null,
    implicitScore: rows.length ? mean(rows.map((r) => r.signals.implicitScore)) : null,
    handoffRate: rows.filter((r) => r.signals.handoffRequested).length / n,
    rephraseRate: rows.filter((r) => r.signals.rephrases + r.signals.corrections > 0).length / n,
    silentExitRate: rows.filter((r) => r.signals.silentExit).length / n,
    conversionRate: rows.filter((r) => r.signals.converted || r.signals.returnStarted).length / n,
    costPerConversation: rows.length ? sum(rows.map((r) => r.costUsd)) / rows.length : 0,
    totalCost: sum(rows.map((r) => r.costUsd)),
    p50LatencyMs: percentile(lat, 0.5),
    p95LatencyMs: percentile(lat, 0.95),
  };
}

/** Daily (or hourly for 24h) buckets in local time; calendar steps keep DST days aligned. */
export function series(rows: ConversationRow[], range: Range) {
  const hourly = range === '24h';
  const end = Date.now();
  const earliest = range === 'all' ? Math.min(end - 6 * 86_400_000, ...rows.map((r) => r.startedAt)) : rangeStart(range);
  const cursor = new Date(earliest);
  if (hourly) cursor.setMinutes(0, 0, 0);
  else cursor.setHours(0, 0, 0, 0);
  const buckets: Array<{ t: number; conversations: number; resolved: number; analyzed: number; flagged: number }> = [];
  while (cursor.getTime() <= end) {
    buckets.push({ t: cursor.getTime(), conversations: 0, resolved: 0, analyzed: 0, flagged: 0 });
    if (hourly) cursor.setHours(cursor.getHours() + 1);
    else cursor.setDate(cursor.getDate() + 1);
  }
  for (const r of rows) {
    let i = buckets.length - 1;
    while (i > 0 && buckets[i].t > r.startedAt) i--;
    const b = buckets[i];
    if (!b || r.startedAt < b.t) continue;
    b.conversations++;
    if (r.analysis) {
      b.analyzed++;
      if (isResolved(r)) b.resolved++;
    }
    if (r.signals.rephrases + r.signals.corrections > 0 || r.signals.handoffRequested || r.signals.silentExit) b.flagged++;
  }
  return { hourly, buckets };
}

export function failureModes(rows: ConversationRow[]) {
  const analyzed = rows.filter((r) => r.analysis);
  const map = new Map<string, { code: string; count: number; resolved: number; examples: Array<{ conversationId: string; sessionId: string; detail: string }> }>();
  for (const r of analyzed) {
    const seen = new Set<string>();
    for (const fm of r.analysis!.failure_modes) {
      if (seen.has(fm.code)) continue;
      seen.add(fm.code);
      const e = map.get(fm.code) ?? { code: fm.code, count: 0, resolved: 0, examples: [] };
      e.count++;
      if (isResolved(r)) e.resolved++;
      if (e.examples.length < 4) e.examples.push({ conversationId: r.id, sessionId: r.sessionId, detail: fm.detail });
      map.set(fm.code, e);
    }
  }
  const baseResolution = analyzed.length ? analyzed.filter(isResolved).length / analyzed.length : 0;
  return Array.from(map.values())
    .map((e) => ({ ...e, share: analyzed.length ? e.count / analyzed.length : 0, resolutionRate: e.count ? e.resolved / e.count : 0, baseResolution }))
    .sort((a, b) => b.count - a.count);
}

export function countBy<T>(rows: T[], key: (r: T) => string | null | undefined) {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = key(r);
    if (!k) continue;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return Array.from(m.entries())
    .map(([k, v]) => ({ key: k, count: v }))
    .sort((a, b) => b.count - a.count);
}
