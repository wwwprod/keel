import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ActionButton } from '@/components/client';
import { LevelTag, OutcomeBadge, Panel, Score, Tag, TrafficTag, VariantTag, ago, clock, dur, ms, usd } from '@/components/ui';
import { analysisJob } from '@/lib/analysis';
import { autoAnalysisStatus } from '@/lib/auto-analysis';
import { db, json } from '@/lib/db';
import { loadCase, runChecks, type Check } from '@/lib/evidence';
import { draftsFor } from '@/lib/fixes';
import { computeSignals, type Ev } from '@/lib/signals';
import { toAnalysis } from '@/lib/queries';
import { FAILURE_MODES, FINDING_KINDS, FINDING_KIND_HELP, FIX_TYPES, INTENTS, ROOT_CAUSES, SIGNALS, label } from '@/lib/taxonomy';
import { toolInfo } from '@/lib/tool-catalog';

export const metadata: Metadata = { title: 'Conversation' };
export const dynamic = 'force-dynamic';

type Item = { ref?: string } & (
  | { kind: 'message'; ts: number; role: 'user' | 'assistant'; content: string; turn: number; meta?: string }
  | { kind: 'tool'; ts: number; name: string; args: unknown; ok: boolean; result: unknown; latency: number }
  | { kind: 'behavior'; ts: number; text: string; tone: 'neutral' | 'good' | 'bad' | 'warn' }
);

const CHECK_LABEL: Record<Check['id'], string> = {
  unbacked_action_claim: 'Claimed an action with no tool call',
  capability_not_enabled: 'Asked for something no enabled tool can do',
  offered_unavailable_capability: 'Offered something it cannot do',
  tool_error: 'Tool returned an error',
  no_lookup_for_order: 'Order number given, no lookup',
};

function RefChip({ r }: { r: string }) {
  return (
    <a href={`#ref-${r}`} className="num inline-flex rounded border border-line bg-panel px-1 text-[11px] font-medium text-control hover:border-control" title={`Jump to ${r} in the timeline`}>
      {r}
    </a>
  );
}

function offset(ts: number, t0: number) {
  const s = Math.max(0, Math.round((ts - t0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function describe(e: Ev, prevShown: number | null): Item | null {
  const p = e.props;
  const b = (text: string, tone: 'neutral' | 'good' | 'bad' | 'warn' = 'neutral'): Item => ({ kind: 'behavior', ts: e.ts, text, tone });
  switch (e.type) {
    case 'page.view':
      return b(`Viewed ${String(p.path ?? '')}`);
    case 'chat.open':
      return b(`Opened chat on ${String(p.page ?? p.path ?? '')}`);
    case 'chat.close':
      return b('Closed chat');
    case 'chat.message_sent': {
      const typing = Number(p.typingMs ?? 0);
      const pause = prevShown ? e.ts - prevShown - typing : 0;
      const parts = [];
      if (p.viaSuggestion) parts.push('Picked a suggested question');
      else if (typing > 0) parts.push(`Typed for ${dur(typing)}`);
      if (Number(p.edits) > 0) parts.push(`${p.edits} deletion${Number(p.edits) === 1 ? '' : 's'}`);
      if (pause > 20_000) parts.push(`after a ${dur(pause)} pause`);
      return parts.length ? b(parts.join(', '), pause > 45_000 ? 'warn' : 'neutral') : null;
    }
    case 'chat.message_shown':
      return null;
    case 'chat.copy':
      return b(`Copied ${p.chars} characters from the reply (a sign the answer was usable, not proof of satisfaction)`, 'good');
    case 'chat.link_click':
      return b(`Followed link to ${String(p.href)}`, 'good');
    case 'chat.feedback':
      return b(p.value === 'up' ? 'Rated the reply helpful' : 'Rated the reply not helpful', p.value === 'up' ? 'good' : 'bad');
    case 'chat.input_abandoned':
      return b(`Typed ${p.chars} characters, then deleted them`, 'warn');
    case 'chat.handoff_click':
      return b('Clicked “Talk to a person”', 'bad');
    case 'click.rage':
      return b(`Clicked “${String(p.label ?? '')}” repeatedly`, 'bad');
    case 'cart.add':
      return b(`Added ${String(p.name ?? p.sku)} to cart`, 'good');
    case 'checkout.start':
      return b('Started checkout', 'good');
    case 'order.placed':
      return b(`Placed order ${String(p.orderId ?? '')}`, 'good');
    case 'page.visibility':
      return p.state === 'hidden' ? b('Switched away from the tab') : null;
    case 'session.end':
    case 'page.exit':
      return b(`Left the site after ${dur(Number(p.sessionDurationMs ?? p.durationMs ?? 0))}`, 'warn');
    default:
      return null;
  }
}

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = db();
  const msgs = d.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY ts, rowid').all(id) as Array<{
    id: string;
    session_id: string;
    role: 'user' | 'assistant';
    content: string;
    ts: number;
    turn: number;
    prompt_version_id: string | null;
    variant: string | null;
    experiment_id: string | null;
  }>;
  if (msgs.length === 0) notFound();
  const sessionId = msgs[0].session_id;
  const session = d.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId) as Record<string, string | number | null>;
  const evRows = d.prepare('SELECT id, type, ts, conversation_id, props FROM events WHERE session_id = ? ORDER BY ts, rowid').all(sessionId) as Array<{
    id: string;
    type: string;
    ts: number;
    conversation_id: string | null;
    props: string;
  }>;
  const events: Array<Ev & { id: string }> = evRows.map((e) => ({ id: e.id, type: e.type, ts: e.ts, conversationId: e.conversation_id, props: json(e.props, {}) }));
  const kase = loadCase(id)!;
  const refById = new Map(Object.values(kase.refs).map((r) => [r.id, r.ref]));
  const liveChecks = runChecks(kase);
  const job = analysisJob(id);
  const auto = autoAnalysisStatus();
  const drafts = draftsFor(id);
  const calls = d.prepare('SELECT * FROM llm_calls WHERE conversation_id = ? ORDER BY ts').all(id) as Array<{
    ts: number;
    model: string;
    latency_ms: number;
    input_tokens: number;
    output_tokens: number;
    cost_usd: number;
    ok: number;
    error: string | null;
  }>;
  const analysisRow = d.prepare('SELECT * FROM analyses WHERE conversation_id = ?').get(id) as Record<string, unknown> | undefined;
  const a = analysisRow ? toAnalysis(analysisRow) : null;
  const version = msgs[0].prompt_version_id
    ? (d.prepare('SELECT version FROM prompt_versions WHERE id = ?').get(msgs[0].prompt_version_id) as { version: number } | undefined)?.version ?? null
    : null;
  const signals = computeSignals(msgs, kase.events, id);

  // Build the merged timeline.
  const t0 = Math.min(msgs[0].ts, ...events.filter((e) => e.type === 'chat.open').map((e) => e.ts).filter((t) => t <= msgs[0].ts + 1));
  const start = events.filter((e) => e.ts < t0).slice(-4);
  const items: Item[] = [];
  let lastShown: number | null = null;
  let prevAssistantTs = 0;
  let userTurn = 0;
  for (const m of msgs) {
    if (m.role === 'user') userTurn++;
    if (m.role === 'assistant') {
      const turnCalls = calls.filter((c) => c.ts > prevAssistantTs && c.ts <= m.ts + 50);
      const meta = turnCalls.length
        ? `${turnCalls.length} model call${turnCalls.length === 1 ? '' : 's'}, ${ms(turnCalls.reduce((x, c) => x + c.latency_ms, 0))}, ${turnCalls.reduce((x, c) => x + (c.input_tokens ?? 0) + (c.output_tokens ?? 0), 0).toLocaleString()} tokens, ${usd(turnCalls.reduce((x, c) => x + (c.cost_usd ?? 0), 0))}`
        : undefined;
      items.push({ kind: 'message', ref: refById.get(m.id), ts: m.ts, role: m.role, content: m.content, turn: userTurn, meta });
      prevAssistantTs = m.ts;
    } else items.push({ kind: 'message', ref: refById.get(m.id), ts: m.ts, role: m.role, content: m.content, turn: userTurn });
  }
  // A page exit followed by another page view is navigation, not leaving.
  const lastView = Math.max(0, ...events.filter((x) => x.type === 'page.view').map((x) => x.ts));
  const shown = [...start, ...events.filter((x) => x.ts >= t0)].filter(
    (x) => !((x.type === 'session.end' || x.type === 'page.exit') && x.ts < lastView) && !(x.type === 'page.visibility' && x.ts < lastView),
  );
  // Only events that belong to this conversation (see loadCase): tool calls and in-window behavior.
  const inCase = new Set([...kase.tools.map((t) => t.id), ...kase.behavior.map((b) => b.id)]);
  for (const e of shown) {
    if (!inCase.has(e.id) && e.type !== 'chat.message_shown') continue;
    if (e.type === 'tool.call' && e.conversationId === id) {
      items.push({ kind: 'tool', ref: refById.get(e.id), ts: e.ts, name: String(e.props.name), args: e.props.args, ok: e.props.ok !== false, result: e.props.result ?? e.props.error, latency: Number(e.props.latencyMs ?? 0) });
      continue;
    }
    if (e.type === 'chat.message_shown') lastShown = e.ts;
    const it = describe(e, lastShown);
    if (it) items.push({ ...it, ref: refById.get(e.id) });
  }
  // Failed model calls (timeouts, API errors) are evidence too: the customer got no reply or a fallback.
  for (const c of calls.filter((x) => !x.ok)) {
    items.push({ kind: 'behavior', ts: c.ts, text: `Model call failed after ${ms(c.latency_ms)}: ${truncate(c.error ?? 'unknown error', 140)}`, tone: 'bad' });
  }
  items.sort((x, y) => x.ts - y.ts || (x.kind === 'behavior' ? -1 : 1));
  const tStart = items.length ? items[0].ts : t0;
  const firstUser = msgs.find((m) => m.role === 'user')!;

  return (
    <>
      <div className="mb-1 text-[12.5px] text-ink-3">
        <Link href="/conversations" className="hover:text-ink">
          Conversations
        </Link>
      </div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-[80ch]">
          <h1 className="text-[20px] font-semibold tracking-tight">{a?.summary ?? firstUser.content}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-2">
            <OutcomeBadge outcome={a?.outcome} />
            {a && <Tag>{label(INTENTS, a.intent)}</Tag>}
            <VariantTag variant={msgs[0].variant} version={version} />
            <TrafficTag traffic={String(session?.traffic ?? 'live')} />
            <span>{clock(msgs[0].ts)}</span>
            <span title="Pseudonymous customer id. Emails and addresses are redacted before Keel stores anything.">{session?.user_id ? String(session.user_id) : 'Guest'}</span>
          </div>
        </div>
        {!process.env.KEEL_RECORDED && (
          <ActionButton url="/api/analysis" body={{ conversationId: id }} pendingLabel="Reviewing… (about 20s)" variant={a ? 'secondary' : 'primary'}>
            {a ? 'Re-run review' : 'Review conversation'}
          </ActionButton>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <Panel title="Timeline" action={<span className="text-[12px] text-ink-3">Messages, tool calls and what the customer did, on one clock</span>}>
          <ol className="relative ml-12 border-l border-line">
            {items.map((it, i) => (
              <li key={i} id={it.ref ? `ref-${it.ref}` : undefined} className="relative pb-4 pl-5 last:pb-0">
                <span className="num absolute top-0.5 -left-[52px] w-10 text-right text-[11.5px] text-ink-3">{offset(it.ts, tStart)}</span>
                <div className="evidence-body">
                {it.ref && <span className="num float-right ml-2 text-[10.5px] text-ink-3" title="Evidence id used in the diagnosis">{it.ref}</span>}
                {it.kind === 'message' && (
                  <>
                    <span className={`absolute top-1.5 -left-[5px] h-2.5 w-2.5 rounded-full border-2 border-panel ${it.role === 'user' ? 'bg-ink' : 'bg-brand'}`} />
                    <div className="text-[12px] font-medium text-ink-2">{it.role === 'user' ? `Customer, turn ${it.turn}` : 'Assistant'}</div>
                    <div className={`mt-1 rounded-md px-3 py-2 text-[13.5px] leading-relaxed whitespace-pre-wrap ${it.role === 'user' ? 'bg-line-2' : 'border border-line bg-panel'}`}>{it.content}</div>
                    {it.meta && <div className="num mt-1 text-[11.5px] text-ink-3">{it.meta}</div>}
                  </>
                )}
                {it.kind === 'tool' && (
                  <>
                    <span className="absolute top-1.5 -left-[4px] h-2 w-2 rotate-45 bg-ink-3" />
                    <details className="text-[12.5px]">
                      <summary className="cursor-pointer text-ink-2">
                        <span className="font-medium text-ink">{it.name}</span>({truncate(JSON.stringify(it.args), 60)}) {it.ok ? '' : <span className="text-critical-ink">failed</span>} <span className="text-ink-3">{ms(it.latency)}</span>
                      </summary>
                      <pre className="mt-1 max-h-48 overflow-auto rounded bg-line-2 p-2 text-[11.5px] whitespace-pre-wrap">{JSON.stringify(it.result, null, 2)}</pre>
                    </details>
                  </>
                )}
                {it.kind === 'behavior' && (
                  <>
                    <span
                      className={`absolute top-1.5 -left-[4px] h-2 w-2 rounded-full ${
                        it.tone === 'good' ? 'bg-good' : it.tone === 'bad' ? 'bg-critical' : it.tone === 'warn' ? 'bg-warn' : 'bg-line'
                      } ring-2 ring-panel`}
                    />
                    <div className={`text-[12.5px] ${it.tone === 'bad' ? 'text-critical-ink' : it.tone === 'good' ? 'text-good-ink' : it.tone === 'warn' ? 'text-warn-ink' : 'text-ink-3'}`}>{it.text}</div>
                  </>
                )}
                </div>
              </li>
            ))}
          </ol>
        </Panel>

        <div className="space-y-5">
          <Panel
            title="Diagnosis"
            action={a && <span className="text-[12px] text-ink-3">{a.trigger === 'auto' ? 'Automatic review' : a.trigger === 'recorded' ? 'Recorded review' : 'Manual review'}, {a.model}{a.cost_usd != null ? `, ${usd(a.cost_usd)}` : ''}</span>}
          >
            {job?.status === 'running' && !a && (
              <p role="status" className="flex items-center gap-2 text-ink-2">
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-ink-3 border-t-transparent" aria-hidden />
                Reviewing now (started {ago(job.updated_at)}). Refresh in a few seconds.
              </p>
            )}
            {job?.status === 'failed' && (
              <div role="alert" className="mb-3 rounded-md border border-critical/30 bg-critical/5 px-3 py-2 text-[13px] text-critical-ink">
                The last review failed: {job.reason}. The timeline below is unaffected; try again with the button above.
              </div>
            )}
            {job?.status === 'skipped' && !a && (
              <div className="mb-3 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-[13px] text-warn-ink">Not reviewed automatically: {job.reason}</div>
            )}
            {!a && job?.status !== 'running' && (
              <p className="text-ink-2">
                Not reviewed yet.{' '}
                {auto.enabled
                  ? auto.capped
                    ? `Automatic review is paused: today's budget of $${auto.dailyBudgetUsd.toFixed(2)} is used. Use the button above.`
                    : `Automatic review runs ${auto.idleSeconds}s after the conversation goes quiet (budget $${auto.dailyBudgetUsd.toFixed(2)} a day, $${auto.spentToday.toFixed(2)} used today).`
                  : 'Automatic review is off. Use the button above.'}{' '}
                A review reads the transcript, tool calls and browser behavior together and cites them by id.
              </p>
            )}
            {a && a.findings.length === 0 && <p className="text-ink-2">No problems found. {a.summary}</p>}
            {a && a.findings.length > 0 && (
              <ol className="space-y-4">
                {a.findings.map((f, i) => {
                  const draft = drafts.find((x) => x.index === i);
                  const tool = f.covering_tool ? toolInfo(f.covering_tool) : null;
                  return (
                    <li key={i} id={`finding-${i}`} className={`scroll-mt-6 rounded-md border px-3 py-3 ${f.kind === 'capability_gap' ? 'border-serious/40 bg-serious/[0.04]' : 'border-critical/25 bg-critical/[0.03]'}`}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Tag tone={f.kind === 'capability_gap' ? 'warn' : 'bad'} title={FINDING_KIND_HELP[f.kind]}>
                          {label(FINDING_KINDS, f.kind)}
                        </Tag>
                        <Tag>{label(FAILURE_MODES, f.failure_code)}</Tag>
                        <LevelTag level={f.level} value={f.confidence} />
                      </div>
                      <h3 className="mt-2 text-[14px] font-semibold">{f.title}</h3>
                      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{f.what_happened}</p>
                      <p className="mt-1 text-[12px] text-ink-3">{FINDING_KIND_HELP[f.kind]}</p>

                      <h4 className="mt-3 text-[12px] font-medium text-ink-2">Evidence</h4>
                      <ul className="mt-1 space-y-1">
                        {f.evidence.map((e, j) => (
                          <li key={j} className="flex gap-2 text-[12.5px]">
                            <RefChip r={e.ref} />
                            <span className="text-ink-2">{e.why}</span>
                          </li>
                        ))}
                      </ul>
                      {f.supported_by.length > 0 && (
                        <p className="mt-2 text-[12.5px] text-good-ink">
                          ✓ Independently checked: {f.supported_by.map((k) => CHECK_LABEL[k]).join('; ')}
                        </p>
                      )}
                      <p className="mt-2 text-[12.5px] text-ink-2">
                        <span className="font-medium text-ink">Why this confidence: </span>
                        {f.confidence_reason}
                      </p>
                      {f.issues.length > 0 && <p className="mt-1 text-[12px] text-warn-ink">Checked against the logs: {f.issues.join(' ')}</p>}

                      <div className="mt-3 rounded-md bg-brand-soft px-3 py-2 text-[13px] text-brand">
                        <span className="font-medium">{label(FIX_TYPES, f.fix_type)}: </span>
                        {f.fix}
                        {f.fix_type === 'tool_change' && (
                          <span className="mt-1 block text-[12px]">
                            {tool ? `Covered by ${tool.name}, which is implemented in the store but not enabled for this version.` : 'No implemented tool covers this yet; it needs engineering work.'}
                          </span>
                        )}
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {draft ? (
                          <Link href={`/prompts/${draft.id}`} className="text-[13px] font-medium text-control hover:underline">
                            Open drafted {draft.change_type === 'tool' ? 'tool change' : 'prompt fix'} (v{draft.version}) →
                          </Link>
                        ) : !process.env.KEEL_RECORDED && (f.fix_type !== 'tool_change' || tool) ? (
                          <ActionButton url="/api/findings/draft" body={{ conversationId: id, index: i }} pendingLabel="Drafting…" redirectTo="/prompts/:id" variant="primary">
                            {f.fix_type === 'tool_change' ? 'Draft tool change' : 'Draft prompt fix'}
                          </ActionButton>
                        ) : null}
                        {!process.env.KEEL_RECORDED && <span className="text-[12px] text-ink-3">Creates a candidate only. Nothing changes for customers until you publish it.</span>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>

          <Panel title="Deterministic checks" action={<span className="text-[12px] text-ink-3">No model involved</span>}>
            {liveChecks.length === 0 ? (
              <p className="text-ink-2">None triggered.</p>
            ) : (
              <ul className="space-y-2 text-[12.5px]">
                {liveChecks.map((k, i) => (
                  <li key={i} className="flex gap-2">
                    <RefChip r={k.ref} />
                    <span>
                      <span className="font-medium">{CHECK_LABEL[k.id]}.</span> <span className="text-ink-2">{k.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Review" action={a && <span className="text-[12px] text-ink-3">{Math.round(a.confidence * 100)}% overall confidence</span>}>
            {!a ? (
              <p className="text-ink-2">Not reviewed yet.</p>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3 text-[12.5px]">
                  <div>
                    <div className="text-ink-3">Satisfaction</div>
                    <div className="mt-1">
                      <Score value={a.satisfaction} />
                    </div>
                  </div>
                  <div>
                    <div className="text-ink-3">Effort</div>
                    <div className="mt-1 capitalize">{a.effort}</div>
                  </div>
                  <div>
                    <div className="text-ink-3">Root cause</div>
                    <div className="mt-1">{label(ROOT_CAUSES, a.root_cause)}</div>
                  </div>
                </div>
                <div>
                  <h3 className="text-[12.5px] font-medium text-ink-2">What the customer’s behavior says</h3>
                  <p className="mt-1 leading-relaxed">{a.behavior_read}</p>
                </div>
                {a.signals.length > 0 && (
                  <div>
                    <h3 className="text-[12.5px] font-medium text-ink-2">Signals</h3>
                    <ul className="mt-1.5 space-y-2">
                      {a.signals.map((s, i) => (
                        <li key={i} className="text-[13px]">
                          <span className="font-medium">{label(SIGNALS, s.signal)}</span>
                          <span className="text-ink-3">, turn {s.turn}</span>
                          <p className="text-ink-2">{s.evidence}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {a.failure_modes.length > 0 && (
                  <div>
                    <h3 className="text-[12.5px] font-medium text-ink-2">What went wrong</h3>
                    <ul className="mt-1.5 space-y-2">
                      {a.failure_modes.map((fm, i) => (
                        <li key={i} className="rounded-md border border-critical/20 bg-critical/[0.03] px-3 py-2 text-[13px]">
                          <Link href={`/conversations?failure=${fm.code}&range=all`} className="font-medium hover:underline">
                            {label(FAILURE_MODES, fm.code)}
                          </Link>
                          <span className="text-ink-3">, turn {fm.turn}</span>
                          <p className="text-ink-2">{fm.detail}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {a.prompt_fix && (
                  <div>
                    <h3 className="text-[12.5px] font-medium text-ink-2">Suggested instruction</h3>
                    <p className="mt-1 rounded-md bg-brand-soft px-3 py-2 text-[13px] text-brand">{a.prompt_fix}</p>
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel title="Measured behavior">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
              {(
                [
                  ['Behavior score', `${signals.implicitScore} / 100`],
                  ['Customer turns', signals.userTurns],
                  ['Rephrases', signals.rephrases],
                  ['Corrections', signals.corrections],
                  ['Asked for a person', signals.handoffRequested ? 'Yes' : 'No'],
                  ['Handed to the team', signals.escalated ? 'Yes' : 'No'],
                  ['Left after a reply', signals.silentExit ? 'Yes' : 'No'],
                  ['Copied or followed links', signals.copies + signals.linkClicks],
                  ['After chat', signals.postChatActions.length ? signals.postChatActions.join(', ') : 'Nothing'],
                  ['Avg wait for reply', ms(signals.avgWaitMs)],
                  ['Avg typing time', ms(signals.avgTypingMs)],
                  ['Long pauses', signals.longHesitations],
                  ['Drafts deleted', signals.inputAbandoned],
                ] as Array<[string, string | number]>
              ).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="num text-right">{v}</dd>
                </div>
              ))}
            </dl>
          </Panel>

          <Panel title="Session">
            <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-[13px]">
              <dt className="text-ink-3">Session</dt>
              <dd className="truncate">{sessionId}</dd>
              <dt className="text-ink-3">Landed on</dt>
              <dd>{String(session?.landing ?? '—')}</dd>
              <dt className="text-ink-3">Viewport</dt>
              <dd>{String(session?.viewport ?? '—')}</dd>
              <dt className="text-ink-3">Model calls</dt>
              <dd className="num">
                {calls.length}, {usd(calls.reduce((x, c) => x + (c.cost_usd ?? 0), 0))}
              </dd>
              <dt className="text-ink-3">Model</dt>
              <dd>{calls[0]?.model ?? '—'}</dd>
            </dl>
          </Panel>
        </div>
      </div>
    </>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n) + '…' : s;
}
