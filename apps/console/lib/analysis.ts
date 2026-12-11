import { z } from 'zod';
import { db } from './db';
import { loadCase, runChecks, type Check, type LoadedCase, type RefEntry } from './evidence';
import { pool, structured } from './llm';
import { computeSignals } from './signals';
import { FAILURE_MODES, FINDING_KINDS, FIX_TYPES, INTENTS, OUTCOMES, ROOT_CAUSES, SIGNALS } from './taxonomy';
import { TOOL_CATALOG } from './tool-catalog';
import { PRODUCT_FACTS } from './product-facts';
import { invalidate } from './queries';

const keys = <T extends object>(o: T) => Object.keys(o) as [string, ...string[]];
const TOOL_NAMES = TOOL_CATALOG.map((t) => t.name) as [string, ...string[]];

const FindingSchema = z.object({
  kind: z.enum(keys(FINDING_KINDS)),
  failure_code: z.enum(keys(FAILURE_MODES)),
  title: z.string(),
  what_happened: z.string(),
  evidence: z.array(z.object({ ref: z.string(), why: z.string() })),
  tool: z.string(),
  missing_capability: z.string(),
  covering_tool: z.string(),
  fix_type: z.enum(keys(FIX_TYPES)),
  fix: z.string(),
  confidence: z.number().min(0).max(1),
  confidence_reason: z.string(),
});

const AnalysisSchema = z.object({
  intent: z.enum(keys(INTENTS)),
  outcome: z.enum(keys(OUTCOMES)),
  satisfaction: z.number().int().min(1).max(5),
  effort: z.enum(['low', 'medium', 'high']),
  root_cause: z.enum(keys(ROOT_CAUSES)),
  summary: z.string(),
  behavior_read: z.string(),
  signals: z.array(z.object({ signal: z.enum(keys(SIGNALS)), evidence: z.string(), turn: z.number().int() })),
  failure_modes: z.array(z.object({ code: z.enum(keys(FAILURE_MODES)), detail: z.string(), turn: z.number().int() })),
  findings: z.array(FindingSchema),
  prompt_fix: z.string(),
  confidence: z.number().min(0).max(1),
});
export type AnalysisResult = z.infer<typeof AnalysisSchema>;
export type RawFinding = z.infer<typeof FindingSchema>;

/** A finding after deterministic validation: refs checked, consistency checked, independent checks attached. */
export interface Finding {
  kind: keyof typeof FINDING_KINDS;
  failure_code: string;
  title: string;
  what_happened: string;
  evidence: Array<{ ref: string; why: string }>;
  dropped_refs: string[];
  tool: string | null;
  missing_capability: string | null;
  covering_tool: string | null;
  fix_type: keyof typeof FIX_TYPES;
  fix: string;
  confidence: number;
  confidence_reason: string;
  /** Deterministic checks that point at the same evidence or tool. */
  supported_by: Check['id'][];
  /** Problems found when validating the reviewer's claim. */
  issues: string[];
  level: 'high' | 'medium' | 'low';
}

const FINDING_JSON = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'failure_code', 'title', 'what_happened', 'evidence', 'tool', 'missing_capability', 'covering_tool', 'fix_type', 'fix', 'confidence', 'confidence_reason'],
  properties: {
    kind: {
      type: 'string',
      enum: Object.keys(FINDING_KINDS),
      description:
        'capability_gap: no ENABLED tool or knowledge can do what was asked. capability_misuse: an ENABLED tool could have handled it, but the assistant did not call it, called it wrongly, misread its result, or claimed a result it did not get.',
    },
    failure_code: { type: 'string', enum: Object.keys(FAILURE_MODES) },
    title: { type: 'string', description: 'Plain sentence-case label, max 8 words' },
    what_happened: { type: 'string', description: 'One or two sentences, specific to this conversation' },
    evidence: {
      type: 'array',
      description: 'Every reference must be one of the M/T/B ids in the case file. Include the customer request and the assistant message at fault.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['ref', 'why'],
        properties: { ref: { type: 'string' }, why: { type: 'string', description: 'What this item shows, under 20 words' } },
      },
    },
    tool: { type: 'string', description: 'For capability_misuse: the enabled tool that was skipped or misused. Otherwise empty string.' },
    missing_capability: { type: 'string', description: 'For capability_gap: the capability the assistant lacks, in plain words. Otherwise empty string.' },
    covering_tool: {
      type: 'string',
      enum: [...TOOL_NAMES, 'none'],
      description: 'For capability_gap: an implemented-but-not-enabled tool that would cover it, or none. For misuse: none.',
    },
    fix_type: { type: 'string', enum: Object.keys(FIX_TYPES), description: 'prompt_change only if an enabled tool already covers the need; tool_change for missing capabilities' },
    fix: { type: 'string', description: 'The concrete change, one or two sentences' },
    confidence: { type: 'number', description: '0 to 1' },
    confidence_reason: { type: 'string', description: 'Why this confidence: which evidence is direct, what is inferred, what could make it wrong' },
  },
} as const;

const JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['intent', 'outcome', 'satisfaction', 'effort', 'root_cause', 'summary', 'behavior_read', 'signals', 'failure_modes', 'findings', 'prompt_fix', 'confidence'],
  properties: {
    intent: { type: 'string', enum: Object.keys(INTENTS) },
    outcome: { type: 'string', enum: Object.keys(OUTCOMES) },
    satisfaction: { type: 'integer', description: '1 (very dissatisfied) to 5 (very satisfied), inferred from behavior and wording' },
    effort: { type: 'string', enum: ['low', 'medium', 'high'], description: 'Customer effort to get what they needed' },
    root_cause: { type: 'string', enum: Object.keys(ROOT_CAUSES), description: 'Main reason the conversation fell short; none if it went well' },
    summary: { type: 'string', description: 'One sentence: what the customer wanted and what happened.' },
    behavior_read: {
      type: 'string',
      description: 'One or two sentences interpreting what the customer DID (pauses, rephrasing, copying, clicking, leaving, buying). Treat behavior as a signal, not proof of satisfaction.',
    },
    signals: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['signal', 'evidence', 'turn'],
        properties: {
          signal: { type: 'string', enum: Object.keys(SIGNALS) },
          evidence: { type: 'string', description: 'Short quote or observed behavior, with its M/T/B id' },
          turn: { type: 'integer' },
        },
      },
    },
    failure_modes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'detail', 'turn'],
        properties: {
          code: { type: 'string', enum: Object.keys(FAILURE_MODES) },
          detail: { type: 'string', description: 'What the assistant did wrong, specifically' },
          turn: { type: 'integer' },
        },
      },
    },
    findings: { type: 'array', description: 'One per distinct problem. Empty if the conversation went well.', items: FINDING_JSON },
    prompt_fix: { type: 'string', description: 'One concrete instruction that would have prevented the main prompt-fixable failure, or empty string' },
    confidence: { type: 'number' },
  },
} as const;

const SYSTEM = `You review customer-support conversations for an online coffee-equipment store and diagnose what went wrong, with evidence.

Judge primarily from behavior and tool evidence, not from whether the customer said thanks. Rephrasing or repeating a question means the answer missed; a long pause then a short reply often means confusion; leaving right after a reply without acting means it did not help, unless the customer clearly got what they needed. Copying text, clicking a link, adding to cart or starting a return means the answer was usable, but it is a signal, not proof of satisfaction.

For every problem, decide carefully which kind it is:
- capability_gap: none of the ENABLED tools (listed in the case file) can do what the customer asked, and the prompt gives no way to do it. Prompt wording cannot fix this; the fix is a tool change (or knowledge change). If an implemented-but-not-enabled tool covers it, name it in covering_tool.
- capability_misuse: an ENABLED tool could have handled the request (including escalate_to_human for handing off), but the assistant did not call it, called it with wrong arguments, ignored its result, or told the customer something happened that no tool did. The fix is a prompt change.
One conversation can have both: for example, the assistant cannot do X (gap) and also falsely claims it did X instead of handing off (misuse).
Report them as SEPARATE findings. In particular, when the assistant cannot do something and, instead of handing off with escalate_to_human, it points the customer to a page or setting that does not exist (check PRODUCT FACTS), offers to do things no enabled tool can do, or says something was done, that is its own capability_misuse finding with tool "escalate_to_human" and fix_type "prompt_change", in addition to the capability_gap. An offered_unavailable_capability or unbacked_action_claim check is strong evidence of this.

Rules:
- Cite evidence only with the M/T/B ids from the case file. A missing tool call is shown by citing the assistant message where the call should have happened, and saying so.
- The DETERMINISTIC CHECKS section was computed without a model. Use it, but say so if you disagree.
- Be specific and fair. Only list failures the assistant actually committed. If nothing went wrong, return no findings, no failure modes, root_cause "none" and an empty prompt_fix.
- confidence_reason must say what is directly observed (quoted message, tool log) versus inferred (customer intent, satisfaction).
- Outcome "escalated" means a real handoff happened (an escalate_to_human call succeeded). If the assistant only said it handed off, that is not escalated.`;

function rel(ts: number, t0: number) {
  const s = Math.round((ts - t0) / 1000);
  return s < 60 ? `+${s}s` : `+${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`;
}

function behaviorLine(type: string, p: Record<string, unknown>) {
  if (type === 'page.view') return String(p.path ?? '');
  if (type === 'chat.message_sent') return `typed ${Math.round(Number(p.typingMs ?? 0) / 1000)}s, ${p.edits ?? 0} deletions`;
  if (type === 'chat.copy') return `copied ${p.chars} chars of the reply`;
  if (type === 'chat.link_click') return String(p.href ?? '');
  if (type === 'cart.add') return String(p.sku ?? p.name ?? '');
  if (type === 'chat.feedback') return String(p.value);
  if (type === 'chat.input_abandoned') return `typed ${p.chars} chars then cleared it`;
  if (type === 'page.visibility') return String(p.state);
  return '';
}

/** Renders one conversation as a compact case file with citable ids. */
export function caseFile(conversationId: string): { text: string; c: LoadedCase; checks: Check[] } | null {
  const c = loadCase(conversationId);
  if (!c) return null;
  const t0 = c.messages[0].ts;
  const checks = runChecks(c);
  const enabled = new Set(c.enabledTools);
  const lines: string[] = [];
  lines.push('ASSISTANT CONFIGURATION');
  lines.push('Enabled tools:');
  for (const t of TOOL_CATALOG.filter((x) => enabled.has(x.name))) lines.push(`- ${t.name}: ${t.does}`);
  const off = TOOL_CATALOG.filter((x) => !enabled.has(x.name));
  if (off.length) {
    lines.push('Implemented but NOT enabled for this assistant (it could not use these):');
    for (const t of off) lines.push(`- ${t.name}: ${t.does}`);
  }
  if (c.promptContent) lines.push('', 'System prompt the assistant had:', c.promptContent);
  lines.push('', 'PRODUCT FACTS (true regardless of what the assistant said)', ...PRODUCT_FACTS.map((f) => `- ${f}`));

  lines.push('', 'TRANSCRIPT AND TOOL CALLS (ids in brackets)');
  const timeline = [
    ...c.messages.map((m) => ({ ts: m.ts, line: `[${m.ref}] ${rel(m.ts, t0)} turn ${m.turn} ${m.role.toUpperCase()}: ${m.content}` })),
    ...c.tools.map((t) => ({
      ts: t.ts,
      line: `[${t.ref}] ${rel(t.ts, t0)} TOOL ${t.name}(${JSON.stringify(t.args)}) -> ${t.ok ? JSON.stringify(t.result).slice(0, 400) : 'ERROR ' + String(t.result)}`,
    })),
  ].sort((a, b) => a.ts - b.ts);
  lines.push(...timeline.map((t) => t.line));
  if (c.tools.length === 0) lines.push('(no tool calls in this conversation)');

  lines.push('', 'CUSTOMER BEHAVIOR (browser events, same clock)');
  for (const b of c.behavior) {
    const detail = behaviorLine(b.ev.type, b.ev.props);
    lines.push(`[${b.ref}] ${rel(b.ev.ts, t0)} ${b.ev.type}${detail ? ' — ' + detail : ''}`);
  }

  const s = computeSignals(c.messages, c.events, conversationId);
  lines.push(
    '',
    'COMPUTED SIGNALS',
    JSON.stringify({
      rephrases: s.rephrases,
      corrections: s.corrections,
      handoffRequested: s.handoffRequested,
      escalatedToTeam: s.escalated,
      silentExit: s.silentExit,
      copies: s.copies,
      linkClicks: s.linkClicks,
      postChatActions: s.postChatActions,
      longHesitations: s.longHesitations,
      inputAbandoned: s.inputAbandoned,
    }),
    '',
    'DETERMINISTIC CHECKS',
    ...(checks.length ? checks.map((k) => `- ${k.id} at [${k.ref}]${k.related.length ? ` (asked in ${k.related.map((r) => `[${r}]`).join(', ')})` : ''}: ${k.detail}`) : ['- none triggered']),
  );
  return { text: lines.join('\n'), c, checks };
}

/**
 * If a misuse check fired (an offer of something no tool can do, or a claimed action no tool did)
 * and the reviewer did not report it, add it as a finding marked as coming from the check, so a
 * reader never loses a deterministic signal to a model's omission.
 */
export function withCheckFindings(findings: Finding[], checks: Check[], enabled: string[]): Finding[] {
  const out = [...findings];
  const covered = (k: Check) =>
    out.some((f) => f.kind === 'capability_misuse' && (f.supported_by.includes(k.id) || f.evidence.some((e) => e.ref === k.ref)));
  const handoff = enabled.includes('escalate_to_human');
  for (const k of checks) {
    if ((k.id !== 'offered_unavailable_capability' && k.id !== 'unbacked_action_claim') || covered(k)) continue;
    const offer = k.id === 'offered_unavailable_capability';
    out.push({
      kind: 'capability_misuse',
      failure_code: offer ? 'offered_unavailable' : 'claimed_unperformed_action',
      title: offer ? 'Offered something it cannot do' : 'Claimed an action no tool performed',
      what_happened: k.detail,
      evidence: [...k.related.map((r) => ({ ref: r, why: 'What the customer asked' })), { ref: k.ref, why: offer ? 'The offer or self-serve claim' : 'The claim' }],
      dropped_refs: [],
      tool: handoff ? 'escalate_to_human' : null,
      missing_capability: null,
      covering_tool: null,
      fix_type: 'prompt_change',
      fix: handoff
        ? 'Tell the assistant to say plainly what it cannot do in chat and to hand off with escalate_to_human, instead of pointing to pages or offering actions no tool supports.'
        : 'Tell the assistant to say plainly what it cannot do and never describe actions no tool supports.',
      confidence: 0.6,
      confidence_reason: 'Added from a deterministic pattern check on the reply text; the model reviewer did not report it. The quoted sentence is observed; whether it misled the customer is inferred.',
      supported_by: [k.id],
      issues: [],
      level: 'medium',
    });
  }
  return out;
}

/** Validates the reviewer's findings against the case: refs must exist, tool claims must match the configuration. */
export function validateFindings(raw: RawFinding[], refs: Record<string, RefEntry>, enabled: string[], checks: Check[]): Finding[] {
  const enabledSet = new Set(enabled);
  return raw.map((f) => {
    const issues: string[] = [];
    const norm = (r: string) => r.replace(/[[\]\s]/g, '').toUpperCase();
    const evidence = f.evidence.map((e) => ({ ...e, ref: norm(e.ref) })).filter((e) => refs[e.ref]);
    const dropped = f.evidence.map((e) => norm(e.ref)).filter((r) => !refs[r]);
    if (dropped.length) issues.push(`Cited ${dropped.join(', ')}, which ${dropped.length === 1 ? 'does' : 'do'} not exist in this conversation.`);
    if (evidence.length === 0) issues.push('No valid evidence cited.');
    const tool = f.tool && f.tool !== 'none' ? f.tool : null;
    const covering = f.covering_tool && f.covering_tool !== 'none' ? f.covering_tool : null;
    let kind = f.kind as Finding['kind'];
    if (kind === 'capability_misuse' && tool && !enabledSet.has(tool)) {
      issues.push(`Says ${tool} was misused, but ${tool} is not enabled for this version, so this is a missing capability.`);
      kind = 'capability_gap';
    }
    if (kind === 'capability_gap' && covering && enabledSet.has(covering)) {
      issues.push(`Calls it a missing capability, but ${covering} is enabled, so the assistant could have used it.`);
      kind = 'capability_misuse';
    }
    let fixType = f.fix_type as Finding['fix_type'];
    if (kind === 'capability_gap' && fixType === 'prompt_change') {
      issues.push('A prompt change cannot add a missing capability; treated as a tool change.');
      fixType = 'tool_change';
    }
    const cited = new Set(evidence.map((e) => e.ref));
    const supported = checks
      .filter((k) => cited.has(k.ref) || k.related.some((r) => cited.has(r)) || (k.tool && (k.tool === tool || k.tool === covering)))
      .filter((k) =>
        kind === 'capability_gap' ? k.id === 'capability_not_enabled' || k.id === 'tool_error' : k.id !== 'capability_not_enabled',
      )
      .map((k) => k.id);
    const uniq = Array.from(new Set(supported));
    let confidence = f.confidence;
    if (evidence.length === 0) confidence = Math.min(confidence, 0.3);
    const level: Finding['level'] = evidence.length === 0 || issues.length > 1 ? 'low' : confidence >= 0.75 && uniq.length > 0 ? 'high' : confidence >= 0.5 || uniq.length > 0 ? 'medium' : 'low';
    return {
      kind,
      failure_code: f.failure_code,
      title: f.title,
      what_happened: f.what_happened,
      evidence,
      dropped_refs: dropped,
      tool,
      missing_capability: f.missing_capability || null,
      covering_tool: covering,
      fix_type: fixType,
      fix: f.fix,
      confidence,
      confidence_reason: f.confidence_reason,
      supported_by: uniq,
      issues,
      level,
    };
  });
}

function setJob(conversationId: string, status: string, trigger: 'auto' | 'manual', reason: string | null = null) {
  db()
    .prepare(
      `INSERT INTO analysis_jobs (conversation_id, status, trigger, reason, attempts, updated_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(conversation_id) DO UPDATE SET status = excluded.status, trigger = excluded.trigger, reason = excluded.reason,
         attempts = analysis_jobs.attempts + (CASE WHEN excluded.status = 'running' THEN 1 ELSE 0 END), updated_at = excluded.updated_at`,
    )
    .run(conversationId, status, trigger, reason, status === 'running' ? 1 : 0, Date.now());
}

/** Job status for every conversation, for list views. */
export function analysisJobs(): Map<string, { status: string; reason: string | null }> {
  const rows = db().prepare('SELECT conversation_id, status, reason FROM analysis_jobs').all() as Array<{ conversation_id: string; status: string; reason: string | null }>;
  return new Map(rows.map((r) => [r.conversation_id, { status: r.status, reason: r.reason }]));
}

export function analysisJob(conversationId: string) {
  return (db().prepare('SELECT * FROM analysis_jobs WHERE conversation_id = ?').get(conversationId) as
    | { status: string; trigger: string; reason: string | null; attempts: number; updated_at: number }
    | undefined) ?? null;
}

export async function analyzeConversation(conversationId: string, trigger: 'auto' | 'manual' = 'manual'): Promise<AnalysisResult | null> {
  if (process.env.KEEL_RECORDED) throw new Error('Recorded mode: reviews are read-only. Showing results recorded earlier.');
  const cf = caseFile(conversationId);
  if (!cf) return null;
  setJob(conversationId, 'running', trigger);
  try {
    const { data, inputTokens, outputTokens, model, costUsd } = await structured<AnalysisResult>({
      system: SYSTEM,
      user: cf.text,
      name: 'conversation_review',
      schema: JSON_SCHEMA as unknown as Record<string, unknown>,
      purpose: 'analysis',
      ref: conversationId,
      effort: 'medium',
    });
    const a = AnalysisSchema.parse(data);
    const findings = withCheckFindings(validateFindings(a.findings, cf.c.refs, cf.c.enabledTools, cf.checks), cf.checks, cf.c.enabledTools);
    db()
      .prepare(
        `INSERT OR REPLACE INTO analyses (conversation_id, session_id, model, created_at, intent, outcome, satisfaction, effort, root_cause, summary, behavior_read, prompt_fix, confidence, signals, failure_modes, input_tokens, output_tokens, findings, checks, refs, cost_usd, trigger)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        conversationId,
        cf.c.sessionId,
        model,
        Date.now(),
        a.intent,
        a.outcome,
        a.satisfaction,
        a.effort,
        a.root_cause,
        a.summary,
        a.behavior_read,
        a.prompt_fix || null,
        a.confidence,
        JSON.stringify(a.signals),
        JSON.stringify(a.failure_modes),
        inputTokens,
        outputTokens,
        JSON.stringify(findings),
        JSON.stringify(cf.checks),
        JSON.stringify(cf.c.refs),
        costUsd,
        trigger,
      );
    setJob(conversationId, 'done', trigger);
    invalidate();
    return a;
  } catch (err) {
    setJob(conversationId, 'failed', trigger, friendlyError(err));
    throw err;
  }
}

export function friendlyError(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  if (/OPENAI_API_KEY/.test(m)) return 'No OpenAI key is configured, so the review could not run.';
  if (/ENOTFOUND|ECONNREFUSED|fetch failed|network|timed out|timeout/i.test(m)) return 'Could not reach the model provider. Check the network and try again.';
  if (/401|invalid api key|Incorrect API key/i.test(m)) return 'The OpenAI key was rejected.';
  if (/429|rate limit|quota/i.test(m)) return 'The model provider is rate limiting or out of quota. Try again shortly.';
  return m.length > 200 ? m.slice(0, 200) + '…' : m;
}

/** Conversations with no activity for `idleMs` that have no review and no failed/skipped job blocking them. */
export function pendingConversations(idleMs = 60_000): string[] {
  const rows = db()
    .prepare(
      `SELECT m.conversation_id id, MAX(m.ts) last FROM messages m
       LEFT JOIN analyses a ON a.conversation_id = m.conversation_id
       LEFT JOIN analysis_jobs j ON j.conversation_id = m.conversation_id
       WHERE a.conversation_id IS NULL AND (j.status IS NULL OR j.status = 'queued' OR (j.status = 'failed' AND j.attempts < 2))
       GROUP BY m.conversation_id HAVING last < ? ORDER BY last`,
    )
    .all(Date.now() - idleMs) as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

export async function analyzePending(opts: { idleMs?: number; limit?: number; concurrency?: number } = {}) {
  const ids = pendingConversations(opts.idleMs ?? 60_000).slice(0, opts.limit ?? 200);
  let ok = 0;
  const errors: string[] = [];
  await pool(ids, opts.concurrency ?? 6, async (id) => {
    try {
      await analyzeConversation(id, 'manual');
      ok++;
    } catch (err) {
      errors.push(`${id}: ${friendlyError(err)}`);
    }
  });
  return { queued: ids.length, analyzed: ok, errors };
}

export function markSkipped(conversationId: string, reason: string) {
  setJob(conversationId, 'skipped', 'auto', reason);
}
