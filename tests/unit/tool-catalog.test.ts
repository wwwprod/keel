import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_TOOLS, TOOL_CATALOG } from '@/lib/tool-catalog';

// The console's catalog must match the tools the store actually implements. Read the store source
// rather than importing it, so this test doesn't need the store's database or an OpenAI client.
const src = fs.readFileSync(path.resolve(__dirname, '../../apps/store/lib/agent.ts'), 'utf8');
const allBlock = src.slice(src.indexOf('export const ALL_TOOLS'), src.indexOf('export const DEFAULT_TOOL_NAMES'));
const storeTools = Array.from(allBlock.matchAll(/^\s{4}name: '([a-z_]+)'/gm), (m) => m[1]);
const defaultsLine = src.slice(src.indexOf('export const DEFAULT_TOOL_NAMES'), src.indexOf(';', src.indexOf('export const DEFAULT_TOOL_NAMES')));
const storeDefaults = Array.from(defaultsLine.matchAll(/'([a-z_]+)'/g), (m) => m[1]);

describe('tool catalog', () => {
  it('lists exactly the tools the store implements', () => {
    expect(storeTools.length).toBeGreaterThanOrEqual(9);
    expect(TOOL_CATALOG.map((t) => t.name).sort()).toEqual([...storeTools].sort());
  });

  it('agrees on which tools are on by default', () => {
    expect([...DEFAULT_TOOLS].sort()).toEqual([...storeDefaults].sort());
    expect(DEFAULT_TOOLS).not.toContain('manage_subscription');
  });
});
