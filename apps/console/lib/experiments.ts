import { assignVariant } from './assign';
import { db } from './db';
import { getPrompt, getVersion, publishVersion } from './prompts';
import { conversations, isResolved, mean, type ConversationRow, type Filters } from './queries';
import { sampleSizePerArm, twoProportion, welch, type MeanTest, type ProportionTest } from './stats';
import { uid } from './util';

export interface Experiment {
  id: string;
  prompt_id: string;
  name: string;
  status: 'running' | 'stopped' | 'shipped';
  control_version_id: string;
  treatment_version_id: string;
  treatment_share: number;
  primary_metric: string;
  started_at: number;
  ended_at: number | null;
  decision: string | null;
}

export function listExperiments(): Experiment[] {
  return db().prepare('SELECT * FROM experiments ORDER BY started_at DESC').all() as Experiment[];
}

export function getExperiment(id: string): Experiment | null {
  return (db().prepare('SELECT * FROM experiments WHERE id = ?').get(id) as Experiment | undefined) ?? null;
}

export function runningExperiment(promptId: string): Experiment | null {
  return (db().prepare("SELECT * FROM experiments WHERE prompt_id = ? AND status = 'running' ORDER BY started_at DESC").get(promptId) as Experiment | undefined) ?? null;
}

export function startExperiment(input: { treatmentVersionId: string; share?: number; metric?: string; name?: string }): Experiment {
  const t = getVersion(input.treatmentVersionId);
  if (!t) throw new Error('version not found');
  const p = getPrompt(t.prompt_id);
  if (runningExperiment(p.id)) throw new Error('This prompt already has a running experiment. Stop it first.');
  if (t.id === p.active_version_id) throw new Error('The live version cannot be its own treatment.');
  const id = uid('ex_');
  db()
    .prepare(
      `INSERT INTO experiments (id, prompt_id, name, status, control_version_id, treatment_version_id, treatment_share, primary_metric, started_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, p.id, input.name || t.title || `v${t.version}`, 'running', p.active_version_id, t.id, input.share ?? 0.5, input.metric ?? t.target_metric ?? 'resolution_rate', Date.now());
  return getExperiment(id)!;
}

export function endExperiment(id: string, decision: 'ship' | 'stop') {
  const e = getExperiment(id);
  if (!e || e.status !== 'running') throw new Error('experiment is not running');
  if (decision === 'ship') publishVersion(e.treatment_version_id);
  db()
    .prepare('UPDATE experiments SET status = ?, ended_at = ?, decision = ? WHERE id = ?')
    .run(decision === 'ship' ? 'shipped' : 'stopped', Date.now(), decision === 'ship' ? 'Shipped treatment' : 'Kept control', id);
}

/** Resolves which prompt version a session gets. Sticky per (session, experiment). */
export function resolveForSession(slug: string, sessionId: string) {
  const d = db();
  const p = getPrompt(slug);
  const exp = runningExperiment(p.id);
  if (exp) {
    let row = d.prepare('SELECT variant, version_id FROM assignments WHERE session_id = ? AND experiment_id = ?').get(sessionId, exp.id) as
      | { variant: 'control' | 'treatment'; version_id: string }
      | undefined;
    if (!row) {
      const variant = assignVariant(sessionId, exp.id, exp.treatment_share);
      const versionId = variant === 'treatment' ? exp.treatment_version_id : exp.control_version_id;
      d.prepare('INSERT OR IGNORE INTO assignments (session_id, experiment_id, variant, version_id, assigned_at) VALUES (?,?,?,?,?)').run(
        sessionId,
        exp.id,
        variant,
        versionId,
        Date.now(),
      );
      row = { variant, version_id: versionId };
    }
    const v = getVersion(row.version_id)!;
    return { slug: p.slug, versionId: v.id, version: v.version, content: v.content, model: p.model, experimentId: exp.id, variant: row.variant, tools: v.tools };
  }
  const v = getVersion(p.active_version_id)!;
  return { slug: p.slug, versionId: v.id, version: v.version, content: v.content, model: p.model, experimentId: null, variant: null, tools: v.tools };
}

export interface ArmStats {
  conversations: number;
  analyzed: number;
  resolved: number;
  satisfaction: number | null;
  implicitScore: number;
  handoffs: number;
  rephrases: number;
  silentExits: number;
  costPerConversation: number;
  avgLatencyMs: number;
}

function arm(rows: ConversationRow[]): ArmStats {
  const analyzed = rows.filter((r) => r.analysis);
  return {
    conversations: rows.length,
    analyzed: analyzed.length,
    resolved: analyzed.filter(isResolved).length,
    satisfaction: analyzed.length ? mean(analyzed.map((r) => r.analysis!.satisfaction)) : null,
    implicitScore: mean(rows.map((r) => r.signals.implicitScore)),
    handoffs: rows.filter((r) => r.signals.handoffRequested).length,
    rephrases: rows.filter((r) => r.signals.rephrases + r.signals.corrections > 0).length,
    silentExits: rows.filter((r) => r.signals.silentExit).length,
    costPerConversation: rows.length ? mean(rows.map((r) => r.costUsd)) : 0,
    avgLatencyMs: rows.length ? mean(rows.map((r) => r.avgLatencyMs)) : 0,
  };
}

export interface ExperimentResults {
  control: ArmStats;
  treatment: ArmStats;
  tests: {
    resolution_rate: ProportionTest | null;
    handoff_rate: ProportionTest | null;
    rephrase_rate: ProportionTest | null;
    silent_exit_rate: ProportionTest | null;
    satisfaction: MeanTest | null;
    implicit_score: MeanTest | null;
  };
  neededPerArm: number | null;
  rows: ConversationRow[];
}

export function experimentResults(id: string, filters: Filters = { range: 'all', traffic: 'all' }): ExperimentResults {
  const rows = conversations(filters).filter((r) => r.experimentId === id);
  const c = rows.filter((r) => r.variant === 'control');
  const t = rows.filter((r) => r.variant === 'treatment');
  const C = arm(c);
  const T = arm(t);
  const sat = (xs: ConversationRow[]) => xs.filter((r) => r.analysis).map((r) => r.analysis!.satisfaction);
  const baseline = C.analyzed ? C.resolved / C.analyzed : null;
  return {
    control: C,
    treatment: T,
    tests: {
      resolution_rate: twoProportion(C.resolved, C.analyzed, T.resolved, T.analyzed),
      handoff_rate: twoProportion(C.handoffs, C.conversations, T.handoffs, T.conversations),
      rephrase_rate: twoProportion(C.rephrases, C.conversations, T.rephrases, T.conversations),
      silent_exit_rate: twoProportion(C.silentExits, C.conversations, T.silentExits, T.conversations),
      satisfaction: welch(sat(c), sat(t)),
      implicit_score: welch(
        c.map((r) => r.signals.implicitScore),
        t.map((r) => r.signals.implicitScore),
      ),
    },
    neededPerArm: baseline == null ? null : sampleSizePerArm(baseline, 0.1),
    rows,
  };
}

export interface AssignmentCheck {
  sessions: { control: number; treatment: number };
  /** Sessions whose messages carry more than one variant. Should be 0: assignment is sticky per session. */
  mixed: number;
  expectedShare: number;
  observedShare: number | null;
  /** z-score of the treatment count against the configured share (sample-ratio check). |z| > 3 means assignment looks broken. */
  z: number | null;
  traffic: { control: Record<string, number>; treatment: Record<string, number> };
}

/** Verifies the split from what was logged, not from the config: per-session variants, share and traffic mix. */
export function assignmentCheck(id: string): AssignmentCheck {
  const e = getExperiment(id);
  const rows = db()
    .prepare(
      `SELECT m.session_id, COALESCE(s.traffic, 'live') traffic, COUNT(DISTINCT m.variant) variants, MIN(m.variant) variant
         FROM messages m LEFT JOIN sessions s ON s.id = m.session_id
        WHERE m.experiment_id = ? GROUP BY m.session_id`,
    )
    .all(id) as Array<{ session_id: string; traffic: string; variants: number; variant: string }>;
  const out: AssignmentCheck = {
    sessions: { control: 0, treatment: 0 },
    mixed: 0,
    expectedShare: e?.treatment_share ?? 0.5,
    observedShare: null,
    z: null,
    traffic: { control: {}, treatment: {} },
  };
  for (const r of rows) {
    if (r.variants > 1) {
      out.mixed++;
      continue;
    }
    const arm = r.variant === 'treatment' ? 'treatment' : 'control';
    out.sessions[arm]++;
    out.traffic[arm][r.traffic] = (out.traffic[arm][r.traffic] ?? 0) + 1;
  }
  const n = out.sessions.control + out.sessions.treatment;
  if (n > 0) {
    const p = out.expectedShare;
    out.observedShare = out.sessions.treatment / n;
    out.z = (out.sessions.treatment - n * p) / Math.sqrt(n * p * (1 - p));
  }
  return out;
}
