import type { Finding } from './analysis';
import { db } from './db';
import { structured } from './llm';
import { activeVersion, createVersion, getPrompt, getVersion, type PromptVersion } from './prompts';
import { toAnalysis } from './queries';
import { FAILURE_MODES, label } from './taxonomy';
import { enabledTools, toolInfo } from './tool-catalog';

/** One-line usage instructions added to the prompt when a tool change enables a tool. */
const TOOL_USAGE: Record<string, string> = {
  manage_subscription:
    'Use manage_subscription to skip the next delivery, pause, resume or cancel a coffee subscription. Get the subscription id from list_customer_orders. When the customer clearly asked to skip, pause or resume, do it and say exactly what changed; confirm before cancelling.',
  cancel_order: 'Use cancel_order for orders that have not shipped. Confirm the order number with the customer before cancelling.',
  change_shipping_address: 'Use change_shipping_address for orders that are still processing. Repeat the full new address back and confirm it before calling it.',
};

const TOOL_TITLE: Record<string, { title: string; need: string }> = {
  manage_subscription: { title: 'Let the assistant change subscriptions', need: 'subscription changes (skip, pause, resume or cancel)' },
  cancel_order: { title: 'Let the assistant cancel unshipped orders', need: 'to cancel an order that has not shipped' },
  change_shipping_address: { title: 'Let the assistant change addresses', need: 'a new shipping address before the order ships' },
};

/** Lines of the base prompt that must survive any prompt edit unchanged: the store policies. */
export function policyLines(content: string): string[] {
  const lines = content.split('\n');
  const start = lines.findIndex((l) => /^store policies:?$/i.test(l.trim()));
  if (start < 0) return [];
  const out: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (!l.trim().startsWith('- ')) break;
    out.push(l.trim());
  }
  return out;
}

export function missingPolicyLines(base: string, candidate: string): string[] {
  const have = new Set(candidate.split('\n').map((l) => l.trim()));
  return policyLines(base).filter((l) => !have.has(l));
}

function loadFinding(conversationId: string, index: number) {
  const row = db().prepare('SELECT * FROM analyses WHERE conversation_id = ?').get(conversationId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Analyze this conversation first.');
  const a = toAnalysis(row);
  const f = a.findings[index];
  if (!f) throw new Error('That finding no longer exists. Re-run the analysis.');
  const conv = db().prepare('SELECT prompt_version_id FROM messages WHERE conversation_id = ? AND prompt_version_id IS NOT NULL LIMIT 1').get(conversationId) as
    | { prompt_version_id: string }
    | undefined;
  return { a, f, ranOn: conv ? getVersion(conv.prompt_version_id) : null };
}

const DRAFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'hypothesis', 'changes', 'prompt'],
  properties: {
    title: { type: 'string', description: 'Sentence case, max 6 words, says what the assistant will do differently' },
    hypothesis: { type: 'string', description: 'One plain sentence: what the change does and which failure it should reduce, e.g. "If the assistant hands off subscription changes instead of pointing to a settings page that does not exist, fewer customers leave with wrong instructions."' },
    changes: { type: 'array', items: { type: 'string' }, description: 'Each edit in plain words, 1 to 3 items' },
    prompt: { type: 'string', description: 'The complete revised system prompt' },
  },
} as const;

/**
 * Turns one finding into a reviewable candidate version. Never publishes anything:
 * the candidate is a draft that a person replays, inspects and approves by hand.
 */
export async function draftFromFinding(conversationId: string, index: number): Promise<PromptVersion> {
  if (process.env.KEEL_RECORDED) throw new Error('Recorded mode: drafting is read-only.');
  const { f, ranOn } = loadFinding(conversationId, index);
  const prompt = getPrompt('support-agent');
  // Baseline is the version the customer actually talked to, so the replay compares like with like.
  const base = ranOn ?? activeVersion(prompt.id);
  const source = { index, title: f.title, kind: f.kind, fix_type: f.fix_type };

  if (f.fix_type === 'tool_change') {
    const tool = f.covering_tool;
    const info = tool ? toolInfo(tool) : undefined;
    if (!tool || !info) {
      throw new Error(
        `No implemented tool covers this (“${f.missing_capability ?? f.title}”). That needs engineering work: build the tool in apps/store/lib/agent.ts, add it to the catalog, then draft again.`,
      );
    }
    const current = enabledTools(base.tools);
    if (current.includes(tool)) throw new Error(`${tool} is already enabled in v${base.version}.`);
    const usage = TOOL_USAGE[tool] ?? `Use ${tool} when the customer asks for it, and confirm before calling it.`;
    return createVersion({
      promptId: prompt.id,
      content: `${base.content.trimEnd()}\n\n${usage}`,
      origin: 'suggested',
      title: TOOL_TITLE[tool]?.title ?? `Turn on ${tool}`,
      hypothesis: `When customers ask for ${TOOL_TITLE[tool]?.need ?? info.does.replace(/\.$/, '').toLowerCase()}, the assistant can do it in chat instead of deflecting, so resolution rate should go up.`,
      changes: [`Tool change: enables ${tool} (${info.does.replace(/\.$/, '')}). The tool code ships in the store; this version turns it on.`, `Prompt: one line on when and how to use ${tool}.`],
      targetMetric: 'resolution_rate',
      evidence: [conversationId],
      parentVersionId: base.id,
      tools: [...current, tool],
      changeType: 'tool',
      sourceConversationId: conversationId,
      sourceFinding: source,
    });
  }

  const enabled = enabledTools(base.tools);
  const user = [
    'CURRENT SYSTEM PROMPT',
    base.content,
    '',
    `ENABLED TOOLS: ${enabled.join(', ')}`,
    '',
    'FINDING TO FIX',
    `Kind: ${f.kind === 'capability_misuse' ? 'capability used badly (an enabled tool could handle it)' : 'missing capability'}`,
    `Failure: ${label(FAILURE_MODES, f.failure_code)}`,
    `What happened: ${f.what_happened}`,
    f.tool ? `Tool involved: ${f.tool}` : '',
    `Reviewer's proposed fix: ${f.fix}`,
  ]
    .filter(Boolean)
    .join('\n');
  const { data } = await structured<{ title: string; hypothesis: string; changes: string[]; prompt: string }>({
    system: `You edit the system prompt of a production support assistant to fix one specific failure.
Rules:
- Make the smallest change that fixes this failure. Add at most three short lines; do not rewrite or reorder the rest.
- Copy every store policy line exactly as written.
- Only mention tools that are enabled. Never promise capabilities the tools don't provide.
- Keep what already works: do not tell the assistant to skip lookups it does now. A handoff should still include what it looked up (order, subscription, dates).
- Write plain, direct instructions.
- Return the whole prompt: the CURRENT SYSTEM PROMPT with your lines added. Do not copy the ENABLED TOOLS line or the FINDING section into it.`,
    user,
    name: 'prompt_fix',
    schema: DRAFT_SCHEMA as unknown as Record<string, unknown>,
    purpose: 'draft',
    ref: conversationId,
  });
  data.prompt = data.prompt
    .split('\n')
    .filter((l) => !/^\s*ENABLED TOOLS:/i.test(l))
    .join('\n');
  const missing = missingPolicyLines(base.content, data.prompt);
  if (missing.length) throw new Error(`The drafted prompt changed store policy text (${missing.length} line${missing.length === 1 ? '' : 's'}), so it was discarded. Try again.`);
  return createVersion({
    promptId: prompt.id,
    content: data.prompt.trim(),
    origin: 'suggested',
    title: data.title,
    hypothesis: data.hypothesis,
    changes: data.changes.slice(0, 3),
    targetMetric: 'resolution_rate',
    evidence: [conversationId],
    parentVersionId: base.id,
    tools: base.tools,
    changeType: 'prompt',
    sourceConversationId: conversationId,
    sourceFinding: source,
  });
}

/** Candidates already drafted from a given finding, so the page can link instead of drafting twice. */
export function draftsFor(conversationId: string): Array<{ id: string; version: number; index: number; status: string; change_type: string | null }> {
  const rows = db()
    .prepare('SELECT id, version, status, change_type, source_finding FROM prompt_versions WHERE source_conversation_id = ? ORDER BY version')
    .all(conversationId) as Array<{ id: string; version: number; status: string; change_type: string | null; source_finding: string | null }>;
  return rows.map((r) => ({ id: r.id, version: r.version, status: r.status, change_type: r.change_type, index: (JSON.parse(r.source_finding ?? '{}') as { index?: number }).index ?? -1 }));
}

export type { Finding };
