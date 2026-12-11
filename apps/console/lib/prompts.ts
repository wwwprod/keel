import { db, json } from './db';
import { uid } from './util';

export interface PromptVersion {
  id: string;
  prompt_id: string;
  version: number;
  content: string;
  status: 'draft' | 'live' | 'archived';
  origin: 'manual' | 'suggested';
  title: string | null;
  hypothesis: string | null;
  changes: string[];
  target_metric: string | null;
  evidence: string[];
  parent_version_id: string | null;
  created_at: number;
  /** Enabled tools; null means the product default. */
  tools: string[] | null;
  change_type: 'prompt' | 'tool' | null;
  source_conversation_id: string | null;
  source_finding: { index: number; title: string; kind: string; fix_type: string } | null;
}

export interface Prompt {
  id: string;
  slug: string;
  name: string;
  model: string;
  active_version_id: string;
}

export function getPrompt(idOrSlug = 'support-agent'): Prompt {
  const p = db().prepare('SELECT * FROM prompts WHERE id = ? OR slug = ?').get(idOrSlug, idOrSlug) as Prompt | undefined;
  if (!p) throw new Error(`prompt not found: ${idOrSlug}`);
  return p;
}

function toVersion(r: Record<string, unknown>): PromptVersion {
  return {
    ...(r as unknown as PromptVersion),
    changes: json(r.changes as string, []),
    evidence: json(r.evidence as string, []),
    tools: json<string[] | null>(r.tools as string, null),
    change_type: (r.change_type as PromptVersion['change_type']) ?? null,
    source_conversation_id: (r.source_conversation_id as string | null) ?? null,
    source_finding: json(r.source_finding as string, null),
  };
}

export function versions(promptId: string): PromptVersion[] {
  return (db().prepare('SELECT * FROM prompt_versions WHERE prompt_id = ? ORDER BY version DESC').all(promptId) as Array<Record<string, unknown>>).map(toVersion);
}

export function getVersion(id: string): PromptVersion | null {
  const r = db().prepare('SELECT * FROM prompt_versions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return r ? toVersion(r) : null;
}

export function activeVersion(promptId: string): PromptVersion {
  const p = getPrompt(promptId);
  const v = getVersion(p.active_version_id);
  if (!v) throw new Error('active version missing');
  return v;
}

export function createVersion(input: {
  promptId: string;
  content: string;
  origin: 'manual' | 'suggested';
  title: string;
  hypothesis?: string | null;
  changes?: string[];
  targetMetric?: string | null;
  evidence?: string[];
  parentVersionId?: string | null;
  tools?: string[] | null;
  changeType?: 'prompt' | 'tool' | null;
  sourceConversationId?: string | null;
  sourceFinding?: PromptVersion['source_finding'];
}): PromptVersion {
  const d = db();
  const next = ((d.prepare('SELECT MAX(version) v FROM prompt_versions WHERE prompt_id = ?').get(input.promptId) as { v: number | null }).v ?? 0) + 1;
  const id = uid('pv_');
  d.prepare(
    `INSERT INTO prompt_versions (id, prompt_id, version, content, status, origin, title, hypothesis, changes, target_metric, evidence, parent_version_id, created_at, tools, change_type, source_conversation_id, source_finding)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    id,
    input.promptId,
    next,
    input.content,
    'draft',
    input.origin,
    input.title,
    input.hypothesis ?? null,
    JSON.stringify(input.changes ?? []),
    input.targetMetric ?? null,
    JSON.stringify(input.evidence ?? []),
    input.parentVersionId ?? null,
    Date.now(),
    input.tools ? JSON.stringify(input.tools) : null,
    input.changeType ?? 'prompt',
    input.sourceConversationId ?? null,
    input.sourceFinding ? JSON.stringify(input.sourceFinding) : null,
  );
  return getVersion(id)!;
}

/** Makes a version live. The previous live version is archived, so rollback is one click. */
export function publishVersion(versionId: string) {
  const d = db();
  const v = getVersion(versionId);
  if (!v) throw new Error('version not found');
  d.transaction(() => {
    d.prepare("UPDATE prompt_versions SET status = 'archived' WHERE prompt_id = ? AND status = 'live'").run(v.prompt_id);
    d.prepare("UPDATE prompt_versions SET status = 'live' WHERE id = ?").run(versionId);
    d.prepare('UPDATE prompts SET active_version_id = ? WHERE id = ?').run(versionId, v.prompt_id);
  })();
}

/** Line diff (LCS) for the version comparison view. */
export function lineDiff(a: string, b: string): Array<{ op: 'same' | 'add' | 'del'; text: string }> {
  const x = a.split('\n');
  const y = b.split('\n');
  const m = x.length;
  const n = y.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: Array<{ op: 'same' | 'add' | 'del'; text: string }> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (x[i] === y[j]) {
      out.push({ op: 'same', text: x[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ op: 'del', text: x[i++] });
    else out.push({ op: 'add', text: y[j++] });
  }
  while (i < m) out.push({ op: 'del', text: x[i++] });
  while (j < n) out.push({ op: 'add', text: y[j++] });
  return out;
}
