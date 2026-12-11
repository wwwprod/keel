import Link from 'next/link';
import { Suspense } from 'react';
import { ActionButton, Filters } from '@/components/client';
import { Columns } from '@/components/charts';
import { Bars } from '@/components/charts-static';
import { Empty, OutcomeBadge, PageHeader, Panel, Stat, ago, ms, pct, usd } from '@/components/ui';
import { pendingConversations } from '@/lib/analysis';
import { listExperiments } from '@/lib/experiments';
import { activeVersion, getPrompt } from '@/lib/prompts';
import { conversations, failureModes, kpis, parseFilters, series } from '@/lib/queries';
import { FAILURE_MODES, INTENTS, label } from '@/lib/taxonomy';

export const dynamic = 'force-dynamic';

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const f = parseFilters(await searchParams);
  const rows = conversations(f);
  const k = kpis(rows);
  const s = series(rows, f.range);
  const modes = failureModes(rows).slice(0, 5);
  const pending = pendingConversations(30_000).length;
  const prompt = getPrompt('support-agent');
  const live = activeVersion(prompt.id);
  const running = listExperiments().find((e) => e.status === 'running');
  const needsAttention = rows
    .filter((r) => (r.analysis && r.analysis.outcome !== 'resolved') || r.signals.handoffRequested || r.signals.silentExit)
    .slice(0, 6);
  const qs = `?range=${f.range}&traffic=${f.traffic}`;

  return (
    <>
      <PageHeader
        title="Overview"
        description="How the support assistant is doing, judged from what customers did as well as what they said."
        actions={
          <Suspense>
            <Filters />
          </Suspense>
        }
      />

      {rows.length === 0 ? (
        <Empty title="No conversations in this range">
          Conversations appear here once the snippet and server SDK are installed. <Link href="/install" className="text-control underline">Install Keel</Link>
        </Empty>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 divide-x divide-y divide-line-2 overflow-hidden rounded-lg border border-line bg-panel sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
            <Stat label="Conversations" value={k.conversations} sub={`${k.sessions} sessions`} href={`/conversations${qs}`} />
            <Stat label="Resolved" value={pct(k.resolutionRate)} sub={`${k.analyzed} analyzed`} href={`/conversations${qs}&outcome=resolved`} />
            <Stat label="Satisfaction" value={k.satisfaction == null ? '—' : `${k.satisfaction.toFixed(1)} / 5`} sub="LLM-judged from behavior" />
            <Stat label="Rephrased or corrected" value={pct(k.rephraseRate)} sub={`Asked for a person ${pct(k.handoffRate)}`} href={`/behavior${qs}`} />
            <Stat label="Left after a reply" value={pct(k.silentExitRate)} sub={`Acted on answer ${pct(k.conversionRate)}`} href={`/behavior${qs}`} />
            <Stat label="Cost per conversation" value={usd(k.costPerConversation)} sub={`p95 model latency ${ms(k.p95LatencyMs)}`} />
          </div>

          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
            <Panel title={s.hourly ? 'Conversations by hour' : 'Conversations by day'}>
              <Columns
                ariaLabel="Conversation volume over time"
                data={s.buckets.map((b) => ({
                  label: s.hourly
                    ? new Date(b.t).toLocaleTimeString('en-US', { hour: 'numeric' })
                    : new Date(b.t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                  value: b.conversations,
                  detail: [`${b.resolved} of ${b.analyzed} analyzed resolved`, `${b.flagged} with friction signals`],
                }))}
              />
            </Panel>
            <Panel title="Top problems" action={<Link href={`/insights${qs}`} className="text-[12.5px] text-control hover:underline">All insights</Link>}>
              {modes.length === 0 ? (
                <p className="text-ink-2">No failure modes found yet. Analyze conversations to see them.</p>
              ) : (
                <Bars
                  rows={modes.map((m) => ({ label: label(FAILURE_MODES, m.code), value: m.share, sub: `(${m.count})`, href: `/insights${qs}#${m.code}` }))}
                  format="pct"
                  max={Math.max(...modes.map((m) => m.share))}
                />
              )}
            </Panel>
          </div>

          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
            <Panel title="Needs attention" pad={false} action={<Link href={`/conversations${qs}&outcome=unresolved`} className="text-[12.5px] text-control hover:underline">View all</Link>}>
              <ul className="divide-y divide-line-2">
                {needsAttention.map((r) => (
                  <li key={r.id}>
                    <Link href={`/conversations/${r.id}`} className="grid grid-cols-[1fr_auto] gap-3 px-4 py-3 hover:bg-line-2/50">
                      <div className="min-w-0">
                        <p className="truncate">{r.analysis?.summary ?? r.firstMessage}</p>
                        <p className="mt-0.5 text-[12px] text-ink-3">
                          {[
                            r.analysis ? label(INTENTS, r.analysis.intent) : 'Not analyzed',
                            ago(r.startedAt),
                            r.signals.handoffRequested ? 'asked for a person' : null,
                            r.signals.silentExit ? 'left after a reply' : null,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </p>
                      </div>
                      <OutcomeBadge outcome={r.analysis?.outcome} />
                    </Link>
                  </li>
                ))}
                {needsAttention.length === 0 && <li className="px-4 py-6 text-ink-2">Nothing flagged in this range.</li>}
              </ul>
            </Panel>
            <div className="space-y-5">
              <Panel title="Analysis">
                <p className="text-ink-2">
                  {pending === 0 ? 'Every finished conversation has been reviewed.' : `${pending} finished conversation${pending === 1 ? '' : 's'} waiting for review.`}
                </p>
                <p className="mt-1 text-[12.5px] text-ink-3">Each review reads the transcript, tool calls and browser behavior.</p>
                {pending > 0 && (
                  <div className="mt-3">
                    <ActionButton url="/api/analysis" variant="primary" pendingLabel="Analyzing…">
                      Analyze {pending} conversation{pending === 1 ? '' : 's'}
                    </ActionButton>
                  </div>
                )}
              </Panel>
              <Panel title="Support assistant prompt" action={<Link href="/prompts" className="text-[12.5px] text-control hover:underline">Manage</Link>}>
                <p>
                  <span className="font-medium">v{live.version}</span> is live
                  {running ? (
                    <>
                      , testing against <Link href={`/experiments/${running.id}`} className="text-control underline">{running.name}</Link>
                    </>
                  ) : (
                    '.'
                  )}
                </p>
                <p className="mt-1 text-[12.5px] text-ink-3">{live.title}. Model {prompt.model}.</p>
              </Panel>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
