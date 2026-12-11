import { analyzeConversation, friendlyError, markSkipped, pendingConversations } from './analysis';
import { autoAnalysisConfig, budgetAllows, spentToday } from './spend';

/**
 * Background reviewer. Every 15 s it reviews conversations that have been idle for
 * KEEL_AUTO_ANALYSIS_IDLE_SECONDS, until today's Keel model spend would pass
 * KEEL_ANALYSIS_DAILY_BUDGET_USD. Past the cap, conversations are marked "skipped" with
 * the reason, and the Analyze button on each conversation still works (manual fallback).
 */
let timer: NodeJS.Timeout | null = null;
let running = false;

export async function tick(): Promise<{ reviewed: number; skipped: number }> {
  const cfg = autoAnalysisConfig();
  if (!cfg.enabled || running) return { reviewed: 0, skipped: 0 };
  running = true;
  let reviewed = 0;
  let skipped = 0;
  try {
    for (const id of pendingConversations(cfg.idleSeconds * 1000).slice(0, 3)) {
      if (!budgetAllows(spentToday(), cfg)) {
        markSkipped(id, `Today's automatic review budget ($${cfg.dailyBudgetUsd.toFixed(2)}) is used up. Analyze it manually, or raise KEEL_ANALYSIS_DAILY_BUDGET_USD.`);
        skipped++;
        continue;
      }
      try {
        await analyzeConversation(id, 'auto');
        reviewed++;
      } catch (err) {
        console.error(`[keel] automatic review of ${id} failed: ${friendlyError(err)}`);
      }
    }
  } finally {
    running = false;
  }
  return { reviewed, skipped };
}

export function startAutoAnalysis() {
  if (timer) return;
  const cfg = autoAnalysisConfig();
  if (!cfg.enabled) {
    console.log('[keel] automatic review is off (KEEL_AUTO_ANALYSIS=off, recorded mode, or no OPENAI_API_KEY). Use Analyze on a conversation.');
    return;
  }
  console.log(`[keel] automatic review on: after ${cfg.idleSeconds}s idle, up to $${cfg.dailyBudgetUsd.toFixed(2)} of model spend per day`);
  timer = setInterval(() => void tick(), 15_000);
  timer.unref?.();
}

export function autoAnalysisStatus() {
  const cfg = autoAnalysisConfig();
  const spent = spentToday();
  return {
    ...cfg,
    spentToday: spent,
    capped: cfg.enabled && !budgetAllows(spent, cfg),
  };
}
