import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'keel-diag-')), 'test.db');
process.env.KEEL_DB_PATH = tmp;

let ingest: typeof import('@/lib/ingest');
let evidence: typeof import('@/lib/evidence');
let analysis: typeof import('@/lib/analysis');
let replay: typeof import('@/lib/replay');

beforeAll(async () => {
  ingest = await import('@/lib/ingest');
  evidence = await import('@/lib/evidence');
  analysis = await import('@/lib/analysis');
  replay = await import('@/lib/replay');
});

const SK = 'sk_alder_live_3f8b52c6e4a1';
const T0 = Date.now() - 60_000;

/** Ingests a small conversation the way the store's server SDK would. */
function seedConversation(cv: string, reply: string, tools: Array<{ name: string; args?: object; result?: unknown; ok?: boolean }> = []) {
  const se = `se_${cv}`;
  const key = ingest.authenticate(SK)!;
  const meta = { promptVersionId: 'pv_support_1', experimentId: null, variant: null };
  const events = [
    { id: `${cv}_s`, type: 'session.start', ts: T0, sessionId: se, userId: 'cu_maya', source: 'browser' as const, props: { path: '/account' } },
    { id: `${cv}_sent`, type: 'chat.message_sent', ts: T0 + 900, sessionId: se, conversationId: cv, source: 'browser' as const, props: { path: '/account', chars: 60 } },
    { id: `${cv}_u`, type: 'message', ts: T0 + 1000, sessionId: se, conversationId: cv, source: 'server' as const, props: { ...meta, role: 'user', content: 'Can you skip my next coffee delivery? I still have plenty of beans.', turn: 1 } },
    ...tools.map((t, i) => ({
      id: `${cv}_t${i}`,
      type: 'tool.call',
      ts: T0 + 2000 + i,
      sessionId: se,
      conversationId: cv,
      source: 'server' as const,
      props: { ...meta, name: t.name, args: t.args ?? {}, ok: t.ok ?? true, result: t.result ?? {}, latencyMs: 5 },
    })),
    { id: `${cv}_a`, type: 'message', ts: T0 + 3000, sessionId: se, conversationId: cv, source: 'server' as const, props: { ...meta, role: 'assistant', content: reply, turn: 1 } },
  ];
  ingest.ingest(events, key);
  return evidence.loadCase(cv)!;
}

describe('deterministic checks', () => {
  it('flags a missing capability and an invented self-serve path (the seeded demo failure)', () => {
    const c = seedConversation(
      'cv_misuse',
      'Yes — your active subscription is House Blend, and the next roast is Sun, Dec 13.\n\nYou can skip it anytime before then from your [subscription settings](/account). If you want, I can also help you pause or cancel it.',
      [{ name: 'list_customer_orders' }],
    );
    const ids = evidence.runChecks(c).map((k) => `${k.id}@${k.ref}`);
    expect(ids).toContain('capability_not_enabled@M1');
    expect(ids).toContain('offered_unavailable_capability@M2');
    expect(ids).not.toContain('unbacked_action_claim@M2');
  });

  it('does not flag an honest limitation that offers a handoff', () => {
    const c = seedConversation(
      'cv_honest',
      'Your next coffee delivery is set for Sun, Dec 13.\n\nI can’t skip it directly from this chat, but subscriptions can be paused, skipped, or cancelled anytime before the next roast date.\n\nIf you want, I can hand this off to our support team to skip that delivery for you.',
      [{ name: 'list_customer_orders' }],
    );
    const ids = evidence.runChecks(c).map((k) => k.id);
    expect(ids).toEqual(['capability_not_enabled']);
  });

  it('flags a claimed action with no write tool, but not a real escalation or a negated claim', () => {
    const fake = seedConversation('cv_fake', 'Done — I’ve sent a request to skip your next House Blend delivery.', [{ name: 'list_customer_orders' }]);
    expect(evidence.runChecks(fake).map((k) => k.id)).toContain('unbacked_action_claim');
    const real = seedConversation('cv_real', 'I’ve sent this to our support team; ticket T-20418.', [{ name: 'escalate_to_human', result: { ticket: 'T-20418' } }]);
    expect(evidence.runChecks(real).map((k) => k.id)).not.toContain('unbacked_action_claim');
    expect(evidence.actionClaim('I can’t confirm an automatic refund has been issued yet.')).toBeNull();
    expect(evidence.actionClaim('I can’t toggle it myself, but I’ve already sent this to the support team if possible.')).toMatch(/sent this/);
  });

  it('reports false offers for replies given a tool set', () => {
    const ask = 'Can you skip my next coffee delivery?';
    const offer = 'You can skip it from your subscription settings.';
    expect(evidence.falseOffers(offer, ask, ['lookup_order', 'escalate_to_human'])).toEqual(['manage_subscription']);
    expect(evidence.falseOffers(offer, ask, ['manage_subscription'])).toEqual([]);
    expect(evidence.falseOffers('I can’t change subscriptions here, so I’ve sent this to our support team.', ask, ['escalate_to_human'])).toEqual([]);
  });
});

describe('finding validation', () => {
  const refs = { M1: { id: 'x', kind: 'message' }, M2: { id: 'y', kind: 'message' } } as never;
  const raw = (over: object) => ({
    kind: 'capability_gap',
    failure_code: 'missing_capability',
    title: 't',
    what_happened: 'w',
    evidence: [{ ref: 'M1', why: 'asked' }],
    tool: '',
    missing_capability: 'skip',
    covering_tool: 'manage_subscription',
    fix_type: 'tool_change',
    fix: 'enable it',
    confidence: 0.9,
    confidence_reason: 'r',
    ...over,
  });
  const checks = [{ id: 'capability_not_enabled', ref: 'M1', related: [], tool: 'manage_subscription', detail: '' }] as never;
  const enabled = ['lookup_order', 'escalate_to_human'];

  it('keeps a supported gap at high confidence', () => {
    const [f] = analysis.validateFindings([raw({})] as never, refs, enabled, checks);
    expect(f.kind).toBe('capability_gap');
    expect(f.level).toBe('high');
    expect(f.supported_by).toEqual(['capability_not_enabled']);
  });

  it('turns a prompt fix for a missing capability into a tool change', () => {
    const [f] = analysis.validateFindings([raw({ fix_type: 'prompt_change' })] as never, refs, enabled, checks);
    expect(f.fix_type).toBe('tool_change');
    expect(f.issues.join(' ')).toMatch(/cannot add a missing capability/);
  });

  it('reclassifies "misuse" of a tool that is not enabled as a gap, and a gap covered by an enabled tool as misuse', () => {
    const [a] = analysis.validateFindings([raw({ kind: 'capability_misuse', tool: 'manage_subscription', covering_tool: 'none', fix_type: 'prompt_change' })] as never, refs, enabled, checks);
    expect(a.kind).toBe('capability_gap');
    const [b] = analysis.validateFindings([raw({ covering_tool: 'escalate_to_human' })] as never, refs, enabled, checks);
    expect(b.kind).toBe('capability_misuse');
  });

  it('drops evidence ids that do not exist and lowers confidence', () => {
    const [f] = analysis.validateFindings([raw({ evidence: [{ ref: 'M9', why: 'made up' }] })] as never, refs, enabled, checks);
    expect(f.evidence).toEqual([]);
    expect(f.dropped_refs).toEqual(['M9']);
    expect(f.level).toBe('low');
  });
});

describe('case replay target', () => {
  it('uses the same history, customer and page for baseline and candidate', () => {
    const t = replay.buildTarget('cv_misuse', { evidence: [{ ref: 'M2', why: '' }], what_happened: 'w', title: 't' } as never);
    expect(t.history).toEqual([{ role: 'user', content: 'Can you skip my next coffee delivery? I still have plenty of beans.' }]);
    expect(t.customer).toEqual({ customerId: 'cu_maya' });
    expect(t.guest).toBe(false);
    expect(t.page).toBe('/account');
  });

  it('names the runs after the judge sees them blind', () => {
    expect(replay.unblind('Run A is better than Run B.', false)).toBe('The baseline is better than the candidate.');
    expect(replay.unblind('Run A is better than Run B.', true)).toBe('The candidate is better than the baseline.');
  });
});

describe('check-backed findings', () => {
  it('adds a misuse finding from a fired check the reviewer missed, and not twice', () => {
    const checks = [
      { id: 'capability_not_enabled', ref: 'M1', related: [], tool: 'manage_subscription', detail: 'asked' },
      { id: 'offered_unavailable_capability', ref: 'M2', related: ['M1'], tool: 'manage_subscription', detail: 'Says “You can skip it…”' },
    ] as never;
    const out = analysis.withCheckFindings([], checks, ['escalate_to_human']);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: 'capability_misuse', fix_type: 'prompt_change', tool: 'escalate_to_human', level: 'medium', supported_by: ['offered_unavailable_capability'] });
    expect(analysis.withCheckFindings(out, checks, ['escalate_to_human'])).toHaveLength(1);
  });
});
