import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'keel-spend-')), 'test.db');
process.env.KEEL_DB_PATH = tmp;

let spend: typeof import('@/lib/spend');
let auto: typeof import('@/lib/auto-analysis');
let ingest: typeof import('@/lib/ingest');
let analysis: typeof import('@/lib/analysis');

beforeAll(async () => {
  spend = await import('@/lib/spend');
  auto = await import('@/lib/auto-analysis');
  ingest = await import('@/lib/ingest');
  analysis = await import('@/lib/analysis');
});

describe('automatic review budget', () => {
  it('is off without a key, in recorded mode, or when switched off', () => {
    expect(spend.autoAnalysisConfig({}).enabled).toBe(false);
    expect(spend.autoAnalysisConfig({ OPENAI_API_KEY: 'x' }).enabled).toBe(true);
    expect(spend.autoAnalysisConfig({ OPENAI_API_KEY: 'x', KEEL_RECORDED: '1' }).enabled).toBe(false);
    expect(spend.autoAnalysisConfig({ OPENAI_API_KEY: 'x', KEEL_AUTO_ANALYSIS: 'off' }).enabled).toBe(false);
  });

  it('reads the cap and falls back to safe defaults', () => {
    expect(spend.autoAnalysisConfig({ KEEL_ANALYSIS_DAILY_BUDGET_USD: '0.25' }).dailyBudgetUsd).toBe(0.25);
    expect(spend.autoAnalysisConfig({ KEEL_ANALYSIS_DAILY_BUDGET_USD: 'lots' }).dailyBudgetUsd).toBe(1);
    expect(spend.autoAnalysisConfig({ KEEL_AUTO_ANALYSIS_IDLE_SECONDS: '1' }).idleSeconds).toBe(45);
  });

  it('only starts a review when the estimate still fits under the cap', () => {
    const cfg = { dailyBudgetUsd: 0.1, estimateUsd: 0.03 };
    expect(spend.budgetAllows(0.07, cfg)).toBe(true);
    expect(spend.budgetAllows(0.071, cfg)).toBe(false);
  });

  it('records spend and, past the cap, marks conversations skipped without calling a model', async () => {
    process.env.OPENAI_API_KEY = 'test-key-not-used';
    process.env.KEEL_ANALYSIS_DAILY_BUDGET_USD = '0.01';
    spend.recordSpend('analysis', 'gpt-5.4', 4000, 1000, 'cv_x');
    expect(spend.spentToday()).toBeGreaterThan(0.01);
    const key = ingest.authenticate('sk_alder_live_3f8b52c6e4a1')!;
    const old = Date.now() - 10 * 60_000;
    ingest.ingest(
      [
        { id: 'b1', type: 'message', ts: old, sessionId: 'se_b', conversationId: 'cv_b', source: 'server', props: { role: 'user', content: 'Where is my order?', turn: 1 } },
        { id: 'b2', type: 'message', ts: old + 1000, sessionId: 'se_b', conversationId: 'cv_b', source: 'server', props: { role: 'assistant', content: 'Which order?', turn: 1 } },
      ],
      key,
    );
    const r = await auto.tick();
    expect(r).toEqual({ reviewed: 0, skipped: 1 });
    const job = analysis.analysisJob('cv_b');
    expect(job?.status).toBe('skipped');
    expect(job?.reason).toMatch(/budget/);
    // Skipped conversations are not picked up again automatically; the manual button still works.
    expect(analysis.pendingConversations(0)).not.toContain('cv_b');
    delete process.env.OPENAI_API_KEY;
  });
});
