import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.STORE_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'alder-')), 'store.db');

let agent: typeof import('../../apps/store/lib/agent');
let store: typeof import('../../apps/store/lib/db');

beforeAll(async () => {
  store = await import('../../apps/store/lib/db');
  agent = await import('../../apps/store/lib/agent');
});

const maya = () => store.db().prepare("SELECT * FROM customers WHERE id = 'cu_maya'").get() as import('../../apps/store/lib/db').Customer;
const ctx = (dryRun: boolean, signedIn = true) => ({ customer: signedIn ? maya() : null, conversationId: 'cv_test', dryRun });
const sub = () => store.db().prepare("SELECT status, next_roast FROM subscriptions WHERE id = 'sub_1'").get() as { status: string; next_roast: number };

describe('store tools that change data', () => {
  it('skips the next delivery; dry run returns the same result but writes nothing', async () => {
    const before = sub();
    const dry = (await agent.runTool('manage_subscription', { subscription_id: 'sub_1', action: 'skip_next' }, ctx(true))) as Record<string, unknown>;
    expect(dry.status).toBe('active');
    expect(dry.skipped_roast).toBeTruthy();
    expect(sub()).toEqual(before);
    const real = (await agent.runTool('manage_subscription', { subscription_id: 'sub_1', action: 'skip_next' }, ctx(false))) as Record<string, unknown>;
    expect(real).toEqual(dry);
    expect(sub().next_roast).toBe(before.next_roast + 14 * 86_400_000);
  });

  it('refuses guests and other customers’ subscriptions', async () => {
    expect(await agent.runTool('manage_subscription', { subscription_id: 'sub_1', action: 'pause' }, ctx(false, false))).toHaveProperty('error');
    expect(await agent.runTool('manage_subscription', { subscription_id: 'sub_999', action: 'pause' }, ctx(false))).toHaveProperty('error');
  });

  it('cancels only unshipped orders', async () => {
    expect(await agent.runTool('cancel_order', { order_id: 'A10517', reason: 'changed mind' }, ctx(true))).toHaveProperty('error'); // shipped
    const ok = (await agent.runTool('cancel_order', { order_id: 'A10544', reason: 'changed mind' }, ctx(true))) as Record<string, unknown>;
    expect(ok.status).toBe('cancelled');
    expect((store.orderById('A10544') as { status: string }).status).toBe('processing'); // dry run
  });

  it('changes the address of a processing order and rejects incomplete addresses', async () => {
    expect(await agent.runTool('change_shipping_address', { order_id: 'A10544', address: 'Oakland' }, ctx(true))).toHaveProperty('error');
    const ok = (await agent.runTool('change_shipping_address', { order_id: 'A10544', address: '12 Example Rd, Oakland, CA 94612' }, ctx(true))) as Record<string, unknown>;
    expect(ok.ships_to).toBe('12 Example Rd, Oakland, CA 94612');
  });

  it('gives each support ticket a new id even after rows are removed (alpha bug: UNIQUE constraint failed: tickets.id)', async () => {
    const a = (await agent.runTool('escalate_to_human', { summary: 'one', priority: 'normal' }, ctx(false))) as { ticket: string };
    const b = (await agent.runTool('escalate_to_human', { summary: 'two', priority: 'normal' }, ctx(false))) as { ticket: string };
    store.db().prepare('DELETE FROM tickets WHERE id = ?').run(a.ticket);
    const c = (await agent.runTool('escalate_to_human', { summary: 'three', priority: 'normal' }, ctx(false))) as { ticket: string };
    expect(new Set([a.ticket, b.ticket, c.ticket]).size).toBe(3);
  });

  it('keeps the new tools off unless a version enables them', () => {
    expect(agent.toolsFor(null).map((t) => t.name)).toEqual(agent.DEFAULT_TOOL_NAMES);
    expect(agent.toolsFor([...agent.DEFAULT_TOOL_NAMES, 'manage_subscription']).map((t) => t.name)).toContain('manage_subscription');
  });
});
