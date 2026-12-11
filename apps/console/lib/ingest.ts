import { z } from 'zod';
import { db, PROJECT_ID } from './db';
import { costUsd } from './pricing';
import { redactDeep, redactText } from '../../../packages/sdk/src/redact';

const EventSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.string().min(1).max(64),
  ts: z.number().int().positive(),
  sessionId: z.string().min(1).max(64),
  conversationId: z.string().max(64).optional().nullable(),
  anonymousId: z.string().max(64).optional().nullable(),
  userId: z.string().max(128).optional().nullable(),
  source: z.enum(['browser', 'server']),
  props: z.record(z.string(), z.unknown()).optional(),
});

export const BatchSchema = z.object({
  sentAt: z.number().optional(),
  events: z.array(EventSchema).min(1).max(200),
});

export type IncomingEvent = z.infer<typeof EventSchema>;

export type KeyKind = 'public' | 'secret';

export function authenticate(key: string | null): { projectId: string; kind: KeyKind } | null {
  if (!key) return null;
  const row = db()
    .prepare('SELECT id, public_key, secret_key FROM projects WHERE public_key = ? OR secret_key = ?')
    .get(key, key) as { id: string; public_key: string; secret_key: string } | undefined;
  if (!row) return null;
  return { projectId: row.id, kind: row.secret_key === key ? 'secret' : 'public' };
}

/** Server-only event types: the browser key cannot write transcripts or model calls. */
const SERVER_ONLY = new Set(['message', 'llm.call', 'tool.call', 'prompt.exposure']);

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function ingest(events: IncomingEvent[], auth: { projectId: string; kind: KeyKind }) {
  const d = db();
  const now = Date.now();
  let accepted = 0;
  let rejected = 0;

  const insertEvent = d.prepare(
    `INSERT OR IGNORE INTO events (id, project_id, session_id, conversation_id, type, source, ts, received_at, props)
     VALUES (@id, @project_id, @session_id, @conversation_id, @type, @source, @ts, @received_at, @props)`,
  );
  const upsertSession = d.prepare(
    `INSERT INTO sessions (id, project_id, anonymous_id, user_id, started_at, last_seen_at, event_count)
     VALUES (@id, @project_id, @anonymous_id, @user_id, @ts, @ts, 1)
     ON CONFLICT(id) DO UPDATE SET
       last_seen_at = MAX(last_seen_at, @ts),
       started_at = MIN(started_at, @ts),
       anonymous_id = COALESCE(sessions.anonymous_id, @anonymous_id),
       user_id = COALESCE(@user_id, sessions.user_id),
       event_count = event_count + 1`,
  );
  const sessionMeta = d.prepare(
    `UPDATE sessions SET traffic = COALESCE(@traffic, traffic), landing = COALESCE(landing, @landing),
       referrer = COALESCE(referrer, @referrer), user_agent = COALESCE(user_agent, @user_agent),
       viewport = COALESCE(viewport, @viewport) WHERE id = @id`,
  );
  const insertMessage = d.prepare(
    `INSERT OR IGNORE INTO messages (id, session_id, conversation_id, role, content, turn, ts, prompt_version_id, experiment_id, variant)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  );
  const insertCall = d.prepare(
    `INSERT OR IGNORE INTO llm_calls (id, session_id, conversation_id, ts, model, latency_ms, input_tokens, output_tokens, cost_usd, ok, error, tool_calls, prompt_version_id, experiment_id, variant)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );

  const tx = d.transaction((batch: IncomingEvent[]) => {
    for (const e of batch) {
      if (auth.kind === 'public' && SERVER_ONLY.has(e.type)) {
        rejected++;
        continue;
      }
      // Defense in depth: the server SDK already redacts, but browser events and other clients may not.
      const props = redactDeep(e.props ?? {});
      const userId = e.userId ? redactText(e.userId) : null;
      const res = insertEvent.run({
        id: e.id,
        project_id: auth.projectId,
        session_id: e.sessionId,
        conversation_id: e.conversationId ?? null,
        type: e.type,
        source: e.source,
        ts: e.ts,
        received_at: now,
        props: JSON.stringify(props),
      });
      if (res.changes === 0) continue; // duplicate delivery
      accepted++;
      upsertSession.run({
        id: e.sessionId,
        project_id: auth.projectId,
        anonymous_id: e.anonymousId ?? null,
        user_id: userId,
        ts: e.ts,
      });
      if (e.type === 'session.start') {
        sessionMeta.run({
          id: e.sessionId,
          traffic: str(props.traffic),
          landing: str(props.landing),
          referrer: str(props.referrer),
          user_agent: str(props.userAgent),
          viewport: str(props.viewport),
        });
      }
      if (e.type === 'message' && e.conversationId) {
        insertMessage.run(
          e.id,
          e.sessionId,
          e.conversationId,
          str(props.role) ?? 'user',
          str(props.content) ?? '',
          num(props.turn) ?? 0,
          e.ts,
          str(props.promptVersionId),
          str(props.experimentId),
          str(props.variant),
        );
      }
      if (e.type === 'llm.call') {
        const model = str(props.model) ?? 'unknown';
        const inTok = num(props.inputTokens);
        const outTok = num(props.outputTokens);
        insertCall.run(
          e.id,
          e.sessionId,
          e.conversationId ?? null,
          e.ts,
          model,
          num(props.latencyMs) ?? 0,
          inTok,
          outTok,
          costUsd(model, inTok, outTok),
          props.ok === false ? 0 : 1,
          str(props.error),
          JSON.stringify(Array.isArray(props.toolCalls) ? props.toolCalls : []),
          str(props.promptVersionId),
          str(props.experimentId),
          str(props.variant),
        );
      }
    }
  });
  tx(events);
  return { accepted, rejected };
}

export { PROJECT_ID };
