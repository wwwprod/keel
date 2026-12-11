import { structured } from './llm';
import { activeVersion, createVersion, getPrompt, type PromptVersion } from './prompts';
import { conversations, failureModes, kpis, type Filters } from './queries';
import { FAILURE_MODES, METRICS, label } from './taxonomy';
import { DEFAULT_TOOLS } from './tool-catalog';

interface Candidate {
  title: string;
  hypothesis: string;
  target_metric: keyof typeof METRICS;
  addresses: string[];
  changes: string[];
  evidence: string[];
  prompt: string;
}

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['candidates'],
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'hypothesis', 'target_metric', 'addresses', 'changes', 'evidence', 'prompt'],
        properties: {
          title: { type: 'string', description: 'Short name for the change, sentence case, max 6 words' },
          hypothesis: { type: 'string', description: 'If we change X, metric Y moves because Z. One sentence.' },
          target_metric: { type: 'string', enum: Object.keys(METRICS) },
          addresses: { type: 'array', items: { type: 'string', enum: Object.keys(FAILURE_MODES) } },
          changes: { type: 'array', items: { type: 'string' }, description: 'Each edit to the prompt in plain words' },
          evidence: { type: 'array', items: { type: 'string' }, description: 'Conversation ids from the evidence that motivated this' },
          prompt: { type: 'string', description: 'The complete revised system prompt' },
        },
      },
    },
  },
} as const;

const SYSTEM = () => `You improve the system prompt of a production customer-support assistant using evidence from real conversations.

Rules:
- Propose targeted, testable edits. Each candidate should change one idea so an A/B test can attribute the effect.
- Keep every store policy fact exactly as written. Never invent policies, prices, timelines or capabilities.
- The assistant has these tools: ${DEFAULT_TOOLS.join(', ')}. Instructions may refer to them. Never promise capabilities these tools don't provide.
- Ground each candidate in the failure modes and behavior signals provided; cite the conversation ids you relied on.
- Write the full revised prompt, not a diff. Keep it concise.
- Write titles, hypotheses and changes in plain language for a product team; name metrics in words ("resolution rate"), not identifiers.`;

export async function suggestCandidates(filters: Filters, count = 3): Promise<PromptVersion[]> {
  const prompt = getPrompt('support-agent');
  const live = activeVersion(prompt.id);
  const rows = conversations(filters).filter((r) => r.analysis);
  if (rows.length < 5) throw new Error('Analyze at least 5 conversations before generating suggestions.');
  const k = kpis(rows);
  const modes = failureModes(rows).slice(0, 7);
  const fixes = rows
    .map((r) => r.analysis!.prompt_fix)
    .filter((x): x is string => !!x)
    .slice(0, 25);

  const flagged = rows
    .filter((r) => r.analysis!.outcome !== 'resolved')
    .slice(0, 8)
    .map((r) => ({
      id: r.id,
      outcome: r.analysis!.outcome,
      behavior: r.analysis!.behavior_read,
      transcript: r.messages.map((m) => `${m.role}: ${m.content}`).join('\n').slice(0, 1400),
    }));

  const user = [
    'CURRENT PROMPT (live, v' + live.version + ')',
    live.content,
    '',
    `METRICS over ${rows.length} analyzed conversations`,
    JSON.stringify({
      resolution_rate: k.resolutionRate,
      satisfaction: k.satisfaction,
      handoff_rate: k.handoffRate,
      rephrase_or_correction_rate: k.rephraseRate,
      silent_exit_rate: k.silentExitRate,
    }),
    '',
    'FAILURE MODES (share of analyzed conversations; resolution rate when present)',
    ...modes.map(
      (m) =>
        `- ${m.code} (${label(FAILURE_MODES, m.code)}): ${(m.share * 100).toFixed(0)}% of conversations, resolution ${(m.resolutionRate * 100).toFixed(0)}% vs ${(m.baseResolution * 100).toFixed(0)}% overall. Examples: ${m.examples
          .map((e) => `[${e.conversationId}] ${e.detail}`)
          .join(' | ')}`,
    ),
    '',
    'REVIEWER SUGGESTED FIXES',
    ...fixes.map((f) => `- ${f}`),
    '',
    'UNRESOLVED CONVERSATIONS',
    ...flagged.map((f) => `### ${f.id} (${f.outcome})\nBehavior: ${f.behavior}\n${f.transcript}`),
    '',
    `Propose ${count} candidates targeting the highest-impact problems.`,
  ].join('\n');

  const { data } = await structured<{ candidates: Candidate[] }>({
    system: SYSTEM(),
    user,
    name: 'prompt_candidates',
    purpose: 'suggest',
    schema: SCHEMA as unknown as Record<string, unknown>,
    effort: 'medium',
  });

  return data.candidates.slice(0, count).map((c) =>
    createVersion({
      promptId: prompt.id,
      content: c.prompt.trim(),
      origin: 'suggested',
      title: c.title,
      hypothesis: c.hypothesis,
      changes: c.changes,
      targetMetric: c.target_metric,
      evidence: c.evidence.filter((id) => rows.some((r) => r.id === id)),
      parentVersionId: live.id,
    }),
  );
}
