export const INTENTS = {
  order_status: 'Order status',
  shipping: 'Shipping',
  returns_refunds: 'Returns & refunds',
  product_advice: 'Product advice',
  troubleshooting: 'Troubleshooting',
  warranty: 'Warranty',
  subscription: 'Subscriptions',
  account_billing: 'Account & billing',
  other: 'Other',
} as const;

export const OUTCOMES = {
  resolved: 'Resolved',
  partially_resolved: 'Partly resolved',
  unresolved: 'Unresolved',
  escalated: 'Escalated',
  abandoned: 'Abandoned',
} as const;

export const FAILURE_MODES = {
  missed_intent: 'Misread the request',
  asked_for_known_info: 'Asked for info it already had',
  skipped_lookup: 'Answered without looking it up',
  policy_error: 'Misstated a policy',
  unsupported_claim: 'Made an unsupported claim',
  generic_troubleshooting: 'Generic troubleshooting',
  verbose: 'Buried the answer',
  no_next_step: 'No clear next step',
  missed_handoff: 'Didn’t hand off when it should have',
  offered_unavailable: 'Offered something it can’t do',
  action_unconfirmed: 'Acted without confirming',
  tone_mismatch: 'Tone didn’t fit',
  claimed_unperformed_action: 'Claimed an action it didn’t take',
  missing_capability: 'Couldn’t do what was asked',
  wrong_tool_use: 'Used a tool wrongly',
} as const;

/** Every finding is one of these two. The distinction decides what kind of fix applies. */
export const FINDING_KINDS = {
  capability_gap: 'Missing capability',
  capability_misuse: 'Capability used badly',
} as const;

export const FINDING_KIND_HELP = {
  capability_gap: 'The assistant has no tool or knowledge that can do what was asked. A prompt alone cannot fix this.',
  capability_misuse: 'The assistant had a tool that could handle this and didn’t use it, or used it wrongly.',
} as const;

export const FIX_TYPES = {
  prompt_change: 'Prompt change',
  tool_change: 'Tool change',
  knowledge_change: 'Knowledge change',
} as const;

export const TRAFFIC = {
  live: 'Live',
  simulated: 'Simulated',
  seeded: 'Seeded',
  recorded: 'Recorded',
} as const;

export const SIGNALS = {
  rephrase: 'Rephrased the question',
  correction: 'Corrected the assistant',
  repeated_question: 'Asked the same thing again',
  frustration_language: 'Frustrated wording',
  handoff_request: 'Asked for a person',
  silent_exit: 'Left right after a reply',
  hesitation: 'Long pause before replying',
  acted_on_answer: 'Acted on the answer',
  positive_ack: 'Confirmed it helped',
  ignored_answer: 'Ignored the answer',
} as const;

export const ROOT_CAUSES = {
  prompt_instructions: 'Prompt instructions',
  missing_knowledge: 'Missing knowledge',
  tool_gap: 'Tool gap',
  model_error: 'Model error',
  customer_side: 'Customer side',
  none: 'None',
} as const;

export const METRICS = {
  resolution_rate: 'Resolution rate',
  satisfaction: 'Satisfaction (LLM-judged)',
  handoff_rate: 'Handoff requests',
  rephrase_rate: 'Rephrase or correction rate',
  silent_exit_rate: 'Silent exits',
  implicit_score: 'Behavior score',
} as const;

export type Metric = keyof typeof METRICS;

export function label<T extends Record<string, string>>(map: T, key: string | null | undefined): string {
  if (!key) return '—';
  return (map as Record<string, string>)[key] ?? key.replace(/_/g, ' ');
}
