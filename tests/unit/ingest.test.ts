import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'keel-')), 'test.db');
process.env.KEEL_DB_PATH = tmp;

let mod: typeof import('@/lib/ingest');
let exp: typeof import('@/lib/experiments');
let prompts: typeof import('@/lib/prompts');
let db: typeof import('@/lib/db');

beforeAll(async () => {
  mod = await import('@/lib/ingest');
  exp = await import('@/lib/experiments');
  prompts = await import('@/lib/prompts');
  db = await import('@/lib/db');
});

const base = { ts: Date.now(), sessionId: 'se_t1', conversationId: 'cv_t1' };

describe('ingest', () => {
  it('authenticates public and secret keys', () => {
    expect(mod.authenticate('pk_alder_live_7c1d0e9a')?.kind).toBe('public');
    expect(mod.authenticate('sk_alder_live_3f8b52c6e4a1')?.kind).toBe('secret');
    expect(mod.authenticate('nope')).toBeNull();
  });

  it('stores events, sessions, messages and model calls idempotently', () => {
    const sk = mod.authenticate('sk_alder_live_3f8b52c6e4a1')!;
    const events = [
      { ...base, id: 'e1', type: 'message', source: 'server' as const, props: { role: 'user', content: 'hi', turn: 1 } },
      { ...base, id: 'e2', type: 'llm.call', source: 'server' as const, props: { model: 'gpt-5.4-mini', latencyMs: 900, inputTokens: 1000, outputTokens: 100 } },
    ];
    expect(mod.ingest(events, sk).accepted).toBe(2);
    expect(mod.ingest(events, sk).accepted).toBe(0);
    const call = db.db().prepare('SELECT cost_usd FROM llm_calls WHERE id = ?').get('e2') as { cost_usd: number };
    expect(call.cost_usd).toBeCloseTo((1000 * 0.75 + 100 * 4.5) / 1e6, 9);
  });

  it('rejects transcript events sent with the browser key', () => {
    const pk = mod.authenticate('pk_alder_live_7c1d0e9a')!;
    const r = mod.ingest([{ ...base, id: 'e3', type: 'message', source: 'browser', props: { role: 'user', content: 'spoof' } }], pk);
    expect(r).toEqual({ accepted: 0, rejected: 1 });
  });

  it('records traffic from session.start', () => {
    const pk = mod.authenticate('pk_alder_live_7c1d0e9a')!;
    mod.ingest([{ ...base, sessionId: 'se_t2', id: 'e4', type: 'session.start', source: 'browser', props: { traffic: 'simulated', landing: '/' } }], pk);
    const s = db.db().prepare('SELECT traffic, landing FROM sessions WHERE id = ?').get('se_t2') as { traffic: string; landing: string };
    expect(s).toEqual({ traffic: 'simulated', landing: '/' });
  });
});

describe('prompt versions and experiments', () => {
  it('serves the live version with no experiment', () => {
    const r = exp.resolveForSession('support-agent', 'se_a');
    expect(r.version).toBe(1);
    expect(r.variant).toBeNull();
  });

  it('assigns sticky arms during an experiment and ships the winner', () => {
    const p = prompts.getPrompt('support-agent');
    const v2 = prompts.createVersion({ promptId: p.id, content: 'v2 prompt text that is long enough', origin: 'manual', title: 'v2', parentVersionId: p.active_version_id });
    const e = exp.startExperiment({ treatmentVersionId: v2.id, share: 0.5 });
    expect(() => exp.startExperiment({ treatmentVersionId: v2.id })).toThrow();
    const arms = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const a = exp.resolveForSession('support-agent', `se_${i}`);
      const b = exp.resolveForSession('support-agent', `se_${i}`);
      expect(a.variant).toBe(b.variant);
      arms.add(String(a.variant));
    }
    expect(arms).toEqual(new Set(['control', 'treatment']));
    exp.endExperiment(e.id, 'ship');
    expect(prompts.getPrompt('support-agent').active_version_id).toBe(v2.id);
    expect(exp.resolveForSession('support-agent', 'se_new').version).toBe(2);
  });

  it('diffs prompt versions line by line', () => {
    const d = prompts.lineDiff('a\nb\nc', 'a\nB\nc\nd');
    expect(d.filter((l) => l.op === 'add').map((l) => l.text)).toEqual(['B', 'd']);
    expect(d.filter((l) => l.op === 'del').map((l) => l.text)).toEqual(['b']);
  });
});
