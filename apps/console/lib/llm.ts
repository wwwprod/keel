import OpenAI from 'openai';
import { recordSpend, type SpendPurpose } from './spend';

let client: OpenAI | null = null;

export function openai(): OpenAI {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not set. Add it to .env at the repository root.');
  client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return client;
}

export const ANALYST_MODEL = process.env.KEEL_ANALYST_MODEL || 'gpt-5.4';

/** Calls the Responses API with a strict JSON schema and returns the parsed object. */
export async function structured<T>(opts: {
  model?: string;
  system: string;
  user: string;
  name: string;
  schema: Record<string, unknown>;
  effort?: 'low' | 'medium' | 'high';
  /** Every Keel-side call is logged to the spend ledger under a purpose. */
  purpose: SpendPurpose;
  ref?: string;
}): Promise<{ data: T; inputTokens: number; outputTokens: number; model: string; costUsd: number }> {
  const res = await openai().responses.create({
    model: opts.model ?? ANALYST_MODEL,
    reasoning: { effort: opts.effort ?? 'low' },
    input: [
      { role: 'system', content: opts.system },
      { role: 'user', content: opts.user },
    ],
    text: { format: { type: 'json_schema', name: opts.name, schema: opts.schema, strict: true } },
  });
  const inputTokens = res.usage?.input_tokens ?? 0;
  const outputTokens = res.usage?.output_tokens ?? 0;
  const costUsd = recordSpend(opts.purpose, res.model, inputTokens, outputTokens, opts.ref);
  const text = res.output_text;
  if (!text) throw new Error(`empty response from ${opts.model ?? ANALYST_MODEL}`);
  return { data: firstJson<T>(text), inputTokens, outputTokens, model: res.model, costUsd };
}

/** Runs async work with bounded concurrency, preserving input order. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Parses the first complete JSON object in a string (models occasionally emit two). */
export function firstJson<T>(text: string): T {
  const start = text.indexOf('{');
  if (start < 0) throw new Error('no JSON object in model output');
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(text.slice(start, i + 1)) as T;
  }
  throw new Error('unterminated JSON object in model output');
}
