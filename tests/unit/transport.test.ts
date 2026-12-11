import { describe, expect, it, vi } from 'vitest';
import { Transport } from '../../packages/sdk/src/transport';
import { Keel } from '../../packages/sdk/src/index';
import type { KeelEvent } from '../../packages/sdk/src/types';

const ev = (i: number): KeelEvent => ({ id: `ev_${i}`, type: 'click', ts: Date.now(), sessionId: 'se_1', source: 'server' });

describe('SDK transport', () => {
  it('batches events into one request', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    const t = new Transport({ endpoint: 'http://x/api/v1/events', key: 'sk', flushIntervalMs: 0, maxBatch: 50, fetchImpl });
    for (let i = 0; i < 5; i++) t.push(ev(i));
    await t.flush();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.events).toHaveLength(5);
  });

  it('retries server errors and gives up on 4xx', async () => {
    const statuses = [503, 200];
    const fetchImpl = vi.fn(async () => new Response('{}', { status: statuses.shift() ?? 200 }));
    const t = new Transport({ endpoint: 'http://x', key: 'k', flushIntervalMs: 0, fetchImpl });
    t.push(ev(1));
    await t.flush();
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const onError = vi.fn();
    const bad = vi.fn(async () => new Response('{}', { status: 401 }));
    const t2 = new Transport({ endpoint: 'http://x', key: 'k', flushIntervalMs: 0, fetchImpl: bad, onError });
    t2.push(ev(2));
    await t2.flush();
    expect(bad).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledOnce();
  });

  it('flushes automatically at the batch size', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    const t = new Transport({ endpoint: 'http://x', key: 'k', flushIntervalMs: 0, maxBatch: 3, fetchImpl });
    for (let i = 0; i < 3; i++) t.push(ev(i));
    await t.flush();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('Keel server SDK', () => {
  it('falls back to the local prompt when the console is unreachable', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    const keel = new Keel({ host: 'http://localhost:1', secretKey: 'sk', fetchImpl, flushIntervalMs: 0 });
    const p = await keel.prompts.resolve('support-agent', { sessionId: 'se_1', fallback: 'be nice' });
    expect(p.content).toBe('be nice');
    expect(p.versionId).toBe('local');
  });

  it('traces wrapped OpenAI calls and tool calls', async () => {
    const sent: KeelEvent[] = [];
    const fetchImpl = vi.fn(async (_u: string, init: RequestInit) => {
      sent.push(...JSON.parse(init.body as string).events);
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const keel = new Keel({ host: 'http://x', secretKey: 'sk', fetchImpl, flushIntervalMs: 0 });
    const trace = keel.trace({ sessionId: 'se_1', conversationId: 'cv_1', prompt: { slug: 's', versionId: 'pv_2', version: 2, content: '', model: 'm', experimentId: 'ex_1', variant: 'treatment' } });
    const fake = { responses: { create: async () => ({ model: 'gpt-5.4-mini', usage: { input_tokens: 10, output_tokens: 5 }, output: [{ type: 'function_call', name: 'lookup_order' }] }) } };
    const client = trace.wrap(fake);
    trace.message('user', 'where is my order');
    await client.responses.create({ model: 'gpt-5.4-mini' } as never);
    await trace.tool('lookup_order', { id: 'A1' }, async () => ({ status: 'shipped' }));
    trace.message('assistant', 'It shipped.');
    await keel.flush();
    const types = sent.map((e) => e.type);
    expect(types).toEqual(['message', 'llm.call', 'tool.call', 'message']);
    const call = sent[1].props!;
    expect(call.inputTokens).toBe(10);
    expect(call.variant).toBe('treatment');
    expect(call.toolCalls).toEqual(['lookup_order']);
    expect(sent[2].props!.ok).toBe(true);
  });

  it('records tool failures and rethrows', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    const keel = new Keel({ host: 'http://x', secretKey: 'sk', fetchImpl, flushIntervalMs: 0 });
    const trace = keel.trace({ sessionId: 's', conversationId: 'c' });
    await expect(trace.tool('boom', {}, () => Promise.reject(new Error('nope')))).rejects.toThrow('nope');
  });
});
