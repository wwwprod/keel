import { db } from './db';
import { costUsd } from './pricing';
import { uid } from './util';

export type SpendPurpose = 'analysis' | 'draft' | 'replay' | 'judge' | 'suggest';

/** Records what a Keel-side model call cost. The store's own assistant calls are tracked separately (llm_calls). */
export function recordSpend(purpose: SpendPurpose, model: string, inputTokens: number, outputTokens: number, ref?: string): number {
  const cost = costUsd(model, inputTokens, outputTokens) ?? 0;
  db().prepare('INSERT INTO llm_spend (id, ts, purpose, model, input_tokens, output_tokens, cost_usd, ref) VALUES (?,?,?,?,?,?,?,?)').run(
    uid('sp_'),
    Date.now(),
    purpose,
    model,
    inputTokens,
    outputTokens,
    cost,
    ref ?? null,
  );
  return cost;
}

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function spentToday(purpose?: SpendPurpose): number {
  const row = purpose
    ? (db().prepare('SELECT COALESCE(SUM(cost_usd), 0) s FROM llm_spend WHERE ts >= ? AND purpose = ?').get(startOfToday(), purpose) as { s: number })
    : (db().prepare('SELECT COALESCE(SUM(cost_usd), 0) s FROM llm_spend WHERE ts >= ?').get(startOfToday()) as { s: number });
  return row.s;
}

export interface AutoAnalysisConfig {
  enabled: boolean;
  dailyBudgetUsd: number;
  idleSeconds: number;
  /** Conservative per-review estimate used before a call, so one review can't overshoot the cap by much. */
  estimateUsd: number;
}

export function autoAnalysisConfig(env: NodeJS.ProcessEnv = process.env): AutoAnalysisConfig {
  const budget = Number(env.KEEL_ANALYSIS_DAILY_BUDGET_USD ?? '1.00');
  const idle = Number(env.KEEL_AUTO_ANALYSIS_IDLE_SECONDS ?? '45');
  return {
    enabled: (env.KEEL_AUTO_ANALYSIS ?? 'on') !== 'off' && !env.KEEL_RECORDED && Boolean(env.OPENAI_API_KEY),
    dailyBudgetUsd: Number.isFinite(budget) && budget >= 0 ? budget : 1,
    idleSeconds: Number.isFinite(idle) && idle >= 5 ? idle : 45,
    estimateUsd: 0.03,
  };
}

/** Pure budget rule, unit-tested: may one more automatic review start? */
export function budgetAllows(spent: number, cfg: Pick<AutoAnalysisConfig, 'dailyBudgetUsd' | 'estimateUsd'>): boolean {
  return spent + cfg.estimateUsd <= cfg.dailyBudgetUsd;
}
