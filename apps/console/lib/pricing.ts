/** USD per 1M tokens, OpenAI standard tier (checked Nov 2026). */
export const PRICES: Record<string, { input: number; output: number }> = {
  'gpt-5.5': { input: 5, output: 30 },
  'gpt-5.4': { input: 2.5, output: 15 },
  'gpt-5.4-mini': { input: 0.75, output: 4.5 },
  'gpt-5.4-nano': { input: 0.2, output: 1.25 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
};

export function priceFor(model: string): { input: number; output: number } | null {
  if (PRICES[model]) return PRICES[model];
  // Dated snapshots, e.g. gpt-5.4-mini-2026-03-17
  const base = Object.keys(PRICES)
    .sort((a, b) => b.length - a.length)
    .find((k) => model.startsWith(k + '-'));
  return base ? PRICES[base] : null;
}

export function costUsd(model: string, inputTokens?: number | null, outputTokens?: number | null): number | null {
  const p = priceFor(model);
  if (!p) return null;
  return ((inputTokens ?? 0) * p.input + (outputTokens ?? 0) * p.output) / 1_000_000;
}
