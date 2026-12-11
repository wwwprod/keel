import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SUPPORT_PROMPT } from './default-prompt';

const ROOT = path.resolve(process.cwd(), process.cwd().includes(`${path.sep}apps${path.sep}`) ? '../..' : '.');
export const DB_PATH = process.env.KEEL_DB_PATH || path.join(ROOT, 'data', 'keel.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  public_key TEXT NOT NULL UNIQUE,
  secret_key TEXT NOT NULL UNIQUE,
  allowed_origins TEXT NOT NULL DEFAULT '*',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  anonymous_id TEXT,
  user_id TEXT,
  traffic TEXT NOT NULL DEFAULT 'live',
  started_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  landing TEXT,
  referrer TEXT,
  user_agent TEXT,
  viewport TEXT,
  event_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sessions_started ON sessions(project_id, started_at);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  conversation_id TEXT,
  type TEXT NOT NULL,
  source TEXT NOT NULL,
  ts INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  props TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS events_session ON events(session_id, ts);
CREATE INDEX IF NOT EXISTS events_type ON events(project_id, type, ts);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  turn INTEGER NOT NULL,
  ts INTEGER NOT NULL,
  prompt_version_id TEXT,
  experiment_id TEXT,
  variant TEXT
);
CREATE INDEX IF NOT EXISTS messages_conv ON messages(conversation_id, ts);
CREATE INDEX IF NOT EXISTS messages_session ON messages(session_id, ts);

CREATE TABLE IF NOT EXISTS llm_calls (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  conversation_id TEXT,
  ts INTEGER NOT NULL,
  model TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_usd REAL,
  ok INTEGER NOT NULL,
  error TEXT,
  tool_calls TEXT,
  prompt_version_id TEXT,
  experiment_id TEXT,
  variant TEXT
);
CREATE INDEX IF NOT EXISTS llm_session ON llm_calls(session_id);

CREATE TABLE IF NOT EXISTS prompts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  model TEXT NOT NULL,
  active_version_id TEXT,
  UNIQUE(project_id, slug)
);

CREATE TABLE IF NOT EXISTS prompt_versions (
  id TEXT PRIMARY KEY,
  prompt_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL,            -- draft | live | archived
  origin TEXT NOT NULL,            -- manual | suggested
  title TEXT,
  hypothesis TEXT,
  changes TEXT,                    -- JSON array of strings
  target_metric TEXT,
  evidence TEXT,                   -- JSON array of session ids
  parent_version_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(prompt_id, version)
);

CREATE TABLE IF NOT EXISTS experiments (
  id TEXT PRIMARY KEY,
  prompt_id TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,            -- running | stopped | shipped
  control_version_id TEXT NOT NULL,
  treatment_version_id TEXT NOT NULL,
  treatment_share REAL NOT NULL DEFAULT 0.5,
  primary_metric TEXT NOT NULL DEFAULT 'resolution_rate',
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  decision TEXT
);

CREATE TABLE IF NOT EXISTS assignments (
  session_id TEXT NOT NULL,
  experiment_id TEXT NOT NULL,
  variant TEXT NOT NULL,
  version_id TEXT NOT NULL,
  assigned_at INTEGER NOT NULL,
  PRIMARY KEY (session_id, experiment_id)
);

CREATE TABLE IF NOT EXISTS analyses (
  conversation_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  model TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  intent TEXT NOT NULL,
  outcome TEXT NOT NULL,
  satisfaction INTEGER NOT NULL,
  effort TEXT NOT NULL,
  root_cause TEXT NOT NULL,
  summary TEXT NOT NULL,
  behavior_read TEXT NOT NULL,
  prompt_fix TEXT,
  confidence REAL NOT NULL,
  signals TEXT NOT NULL,           -- JSON [{signal, evidence, turn}]
  failure_modes TEXT NOT NULL,     -- JSON [{code, detail, turn}]
  input_tokens INTEGER,
  output_tokens INTEGER
);

CREATE TABLE IF NOT EXISTS replays (
  id TEXT PRIMARY KEY,
  prompt_id TEXT NOT NULL,
  baseline_version_id TEXT NOT NULL,
  candidate_version_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL,            -- running | done | failed
  summary TEXT                     -- JSON
);

CREATE TABLE IF NOT EXISTS analysis_jobs (
  conversation_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,            -- queued | running | done | failed | skipped
  trigger TEXT NOT NULL,           -- auto | manual
  reason TEXT,                     -- why it was skipped or failed, in plain words
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS llm_spend (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  purpose TEXT NOT NULL,           -- analysis | draft | replay | judge | suggest
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cost_usd REAL NOT NULL,
  ref TEXT
);
CREATE INDEX IF NOT EXISTS llm_spend_ts ON llm_spend(ts);

CREATE TABLE IF NOT EXISTS replay_cases (
  id TEXT PRIMARY KEY,
  replay_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  user_message TEXT NOT NULL,
  baseline_reply TEXT,
  candidate_reply TEXT,
  winner TEXT,                     -- baseline | candidate | tie
  reason TEXT
);
`;

/** Columns added after the alpha. Existing databases are upgraded in place; nothing is dropped. */
const MIGRATIONS: Array<[table: string, column: string, type: string]> = [
  ['prompt_versions', 'tools', 'TEXT'], // JSON array of enabled tool names; NULL = product default
  ['prompt_versions', 'change_type', 'TEXT'], // prompt | tool
  ['prompt_versions', 'source_conversation_id', 'TEXT'],
  ['prompt_versions', 'source_finding', 'TEXT'], // JSON of the finding that motivated the change
  ['analyses', 'findings', 'TEXT'], // JSON [{kind, title, evidence_refs, fix_type, fix, confidence, ...}]
  ['analyses', 'checks', 'TEXT'], // JSON deterministic checks run against the evidence
  ['analyses', 'refs', 'TEXT'], // JSON map of evidence ref -> {kind, id, ts}
  ['analyses', 'cost_usd', 'REAL'],
  ['analyses', 'trigger', 'TEXT'], // auto | manual | recorded
  ['replays', 'conversation_id', 'TEXT'], // set for single-case replays
  ['replays', 'samples', 'INTEGER'],
  ['replays', 'error', 'TEXT'],
  ['replay_cases', 'baseline_tools', 'TEXT'],
  ['replay_cases', 'candidate_tools', 'TEXT'],
  ['replay_cases', 'sample', 'INTEGER'],
  ['replay_cases', 'history', 'TEXT'],
];

function migrate(d: Database.Database) {
  for (const [table, column, type] of MIGRATIONS) {
    const cols = d.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

let _db: Database.Database | null = null;

export const PROJECT_ID = 'prj_alder';

export function db(): Database.Database {
  if (_db) return _db;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const d = new Database(DB_PATH);
  d.pragma('journal_mode = WAL');
  d.pragma('busy_timeout = 5000');
  d.exec(SCHEMA);
  migrate(d);
  bootstrap(d);
  _db = d;
  return d;
}

/** First run: create the project, its keys and the support prompt (v1, live). */
function bootstrap(d: Database.Database) {
  const exists = d.prepare('SELECT 1 FROM projects WHERE id = ?').get(PROJECT_ID);
  if (exists) return;
  const now = Date.now();
  const pk = process.env.KEEL_PUBLIC_KEY || 'pk_alder_live_7c1d0e9a';
  const sk = process.env.KEEL_SECRET_KEY || 'sk_alder_live_3f8b52c6e4a1';
  d.prepare('INSERT INTO projects (id, name, public_key, secret_key, allowed_origins, created_at) VALUES (?,?,?,?,?,?)').run(
    PROJECT_ID,
    'Alder Coffee Supply',
    pk,
    sk,
    '*',
    now,
  );
  d.prepare('INSERT INTO prompts (id, project_id, slug, name, model, active_version_id) VALUES (?,?,?,?,?,?)').run(
    'pr_support',
    PROJECT_ID,
    'support-agent',
    'Support assistant',
    'gpt-5.4-mini',
    'pv_support_1',
  );
  d.prepare(
    `INSERT INTO prompt_versions (id, prompt_id, version, content, status, origin, title, hypothesis, changes, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run('pv_support_1', 'pr_support', 1, DEFAULT_SUPPORT_PROMPT, 'live', 'manual', 'Initial release', null, '[]', now);
}

export function json<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
