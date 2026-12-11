import type { NextConfig } from 'next';
import fs from 'node:fs';
import path from 'node:path';

/** Reads the repository-root .env without overriding variables already set. Works on Node 20.9+. */
function loadRootEnv(file: string) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

// One .env at the repository root serves every app.
loadRootEnv(path.resolve(process.cwd(), '../../.env'));

const config: NextConfig = {
  serverExternalPackages: ['better-sqlite3'],
  devIndicators: false,
  transpilePackages: ['@keel/sdk'],
  turbopack: { root: path.resolve(process.cwd(), '../..') },
};

export default config;
