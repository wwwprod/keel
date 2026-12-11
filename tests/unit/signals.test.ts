import { describe, expect, it } from 'vitest';
import { computeSignals, implicitScore, jaccard, tokens, type Ev, type Msg } from '@/lib/signals';

const t0 = 1_700_000_000_000;
const m = (role: 'user' | 'assistant', content: string, s: number, turn = 1): Msg => ({ role, content, ts: t0 + s * 1000, turn });
const e = (type: string, s: number, props: Record<string, unknown> = {}, conversationId: string | null = 'cv'): Ev => ({ type, ts: t0 + s * 1000, conversationId, props });

describe('behavior signals', () => {
  it('tokenizes and compares messages', () => {
    expect(jaccard(tokens('where is my kettle order'), tokens('where is my kettle order?'))).toBe(1);
    expect(jaccard(tokens('return grinder'), tokens('cold brew ratio'))).toBe(0);
  });

  it('detects rephrasing and corrections', () => {
    const s = computeSignals(
      [
        m('user', 'Where is my kettle order?', 0, 1),
        m('assistant', 'Can you share your order number?', 5),
        m('user', 'I already told you, the kettle order, where is it', 30, 2),
        m('assistant', 'Here are the details.', 35),
      ],
      [],
      'cv',
    );
    expect(s.corrections).toBe(1);
    expect(s.rephrases).toBe(1);
    expect(s.userTurns).toBe(2);
  });

  it('separates asking for a person from escalation by the assistant', () => {
    const asked = computeSignals([m('user', 'can I talk to a real person', 0)], [], 'cv');
    expect(asked.handoffRequested).toBe(true);
    expect(asked.escalated).toBe(false);
    const escalated = computeSignals([m('user', 'change my address', 0)], [e('tool.call', 2, { name: 'escalate_to_human', ok: true })], 'cv');
    expect(escalated.handoffRequested).toBe(false);
    expect(escalated.escalated).toBe(true);
  });

  it('counts leaving while the assistant awaits an answer as a silent exit', () => {
    const s = computeSignals([m('user', 'refund', 0), m('assistant', 'Which order is this about?', 4)], [e('session.end', 20, {}, null)], 'cv');
    expect(s.silentExit).toBe(true);
  });

  it('treats leaving after a plain answer as neutral', () => {
    const s = computeSignals([m('user', 'when does my order arrive', 0), m('assistant', 'It arrives Friday, Nov 6.', 4)], [e('session.end', 20, {}, null)], 'cv');
    expect(s.silentExit).toBe(false);
  });

  it('credits acting on the answer', () => {
    const s = computeSignals(
      [m('user', 'which grinder for espresso', 0), m('assistant', 'The [Burr Grinder Pro](/products/burr-grinder-pro).', 4)],
      [e('chat.link_click', 10, { href: '/products/burr-grinder-pro' }), e('cart.add', 20, { sku: 'GR-PRO' }, null)],
      'cv',
    );
    expect(s.linkClicks).toBe(1);
    expect(s.converted).toBe(true);
    expect(s.implicitScore).toBeGreaterThan(80);
  });

  it('flags long pauses before replying', () => {
    const s = computeSignals(
      [m('user', 'hi', 0), m('assistant', 'Hello! What can I help with?', 3), m('user', 'my grinder', 70, 2)],
      [e('chat.message_shown', 3, { waitMs: 3000 }), e('chat.message_sent', 70, { typingMs: 4000 })],
      'cv',
    );
    expect(s.longHesitations).toBe(1);
  });

  it('keeps the implicit score within 0-100', () => {
    const base = computeSignals([m('user', 'x', 0)], [], 'cv');
    expect(implicitScore({ ...base, rephrases: 10, corrections: 10, handoffRequested: true, silentExit: true, feedbackDown: 5 })).toBe(0);
    expect(implicitScore({ ...base, gratitude: true, copies: 3, converted: true, feedbackUp: 10 })).toBe(100);
  });
});
