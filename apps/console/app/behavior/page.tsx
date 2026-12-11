import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Filters } from '@/components/client';
import { Columns } from '@/components/charts';
import { Bars, DotCompare } from '@/components/charts-static';
import { Empty, PageHeader, Panel, Stat, ms, pct } from '@/components/ui';
import { db, PROJECT_ID } from '@/lib/db';
import { conversations, isResolved, mean, parseFilters, rangeStart, type ConversationRow } from '@/lib/queries';
import { percentile } from '@/lib/stats';

export const metadata: Metadata = { title: 'Behavior' };
export const dynamic = 'force-dynamic';

function pearson(xs: number[], ys: number[]) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}

export default async function Behavior({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const f = parseFilters(await searchParams);
  const rows = conversations(f);
  const since = rangeStart(f.range);
  const traffic = f.traffic === 'all' ? '' : 'AND traffic = @traffic';
  const sessions = db()
    .prepare(`SELECT id FROM sessions WHERE project_id = @p AND started_at >= @since ${traffic}`)
    .all({ p: PROJECT_ID, since, traffic: f.traffic }) as Array<{ id: string }>;
  const sessionIds = sessions.map((s) => s.id);
  const typesBySession = new Map<string, Set<string>>();
  if (sessionIds.length) {
    const evs = db()
      .prepare(`SELECT DISTINCT session_id, type FROM events WHERE session_id IN (${sessionIds.map(() => '?').join(',')})`)
      .all(...sessionIds) as Array<{ session_id: string; type: string }>;
    for (const e of evs) {
      const s = typesBySession.get(e.session_id) ?? new Set<string>();
      s.add(e.type);
      typesBySession.set(e.session_id, s);
    }
  }
  const has = (t: string) => sessionIds.filter((id) => typesBySession.get(id)?.has(t)).length;
  const actedSessions = new Set(rows.filter((r) => r.signals.copies + r.signals.linkClicks > 0 || r.signals.converted || r.signals.returnStarted).map((r) => r.sessionId)).size;

  const funnel = [
    { label: 'Visited the store', value: sessionIds.length },
    { label: 'Opened support chat', value: has('chat.open') },
    { label: 'Sent a message', value: has('chat.message_sent') },
    { label: 'Got a reply', value: has('chat.message_shown') },
    { label: 'Acted on a reply', value: actedSessions },
  ];

  const analyzed = rows.filter((r) => r.analysis);
  const impact = (lbl: string, test: (r: ConversationRow) => boolean) => {
    const w = analyzed.filter(test);
    const wo = analyzed.filter((r) => !test(r));
    return {
      label: lbl,
      a: w.length ? w.filter(isResolved).length / w.length : null,
      b: wo.length ? wo.filter(isResolved).length / wo.length : null,
      n: `${w.length} vs ${wo.length}`,
    };
  };
  const impacts = [
    impact('Rephrased or corrected', (r) => r.signals.rephrases + r.signals.corrections > 0),
    impact('Asked for a person', (r) => r.signals.handoffRequested),
    impact('Left right after a reply', (r) => r.signals.silentExit),
    impact('Paused 45s+ before replying', (r) => r.signals.longHesitations > 0),
    impact('Deleted a draft', (r) => r.signals.inputAbandoned > 0),
    impact('Copied or followed a link', (r) => r.signals.copies + r.signals.linkClicks > 0),
    impact('Three or more turns', (r) => r.signals.userTurns >= 3),
  ];

  const bySat = [1, 2, 3, 4, 5].map((s) => {
    const g = analyzed.filter((r) => r.analysis!.satisfaction === s);
    return { label: `${s}`, value: g.length ? Math.round(mean(g.map((r) => r.signals.implicitScore))) : 0, detail: [`${g.length} conversations`] };
  });
  const corr = pearson(
    analyzed.map((r) => r.signals.implicitScore),
    analyzed.map((r) => r.analysis!.satisfaction),
  );

  const waits = rows.map((r) => r.signals.avgWaitMs).filter((x): x is number => x != null);
  const typing = rows.map((r) => r.signals.avgTypingMs).filter((x): x is number => x != null);
  const after = [
    { label: 'Followed a link from the reply', value: rows.filter((r) => r.signals.linkClicks > 0).length },
    { label: 'Copied text from the reply', value: rows.filter((r) => r.signals.copies > 0).length },
    { label: 'Added to cart', value: rows.filter((r) => r.signals.postChatActions.includes('cart.add')).length },
    { label: 'Placed an order', value: rows.filter((r) => r.signals.postChatActions.includes('order.placed')).length },
    { label: 'Started a return', value: rows.filter((r) => r.signals.returnStarted).length },
    { label: 'Handed to the support team', value: rows.filter((r) => r.signals.escalated).length },
    { label: 'Rated a reply', value: rows.filter((r) => r.signals.feedbackUp + r.signals.feedbackDown > 0).length },
  ];

  return (
    <>
      <PageHeader
        title="Behavior"
        description="What customers did around the assistant, and which behaviors predict a conversation going badly."
        actions={
          <Suspense>
            <Filters />
          </Suspense>
        }
      />
      {rows.length === 0 ? (
        <Empty title="No behavior recorded in this range" />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 divide-x divide-y divide-line-2 overflow-hidden rounded-lg border border-line bg-panel lg:grid-cols-4 lg:divide-y-0">
            <Stat label="Median wait for a reply" value={ms(percentile(waits, 0.5))} sub={`p90 ${ms(percentile(waits, 0.9))}`} />
            <Stat label="Median typing time" value={ms(percentile(typing, 0.5))} sub="first keystroke to send" />
            <Stat label="Explicit ratings" value={pct(rows.filter((r) => r.signals.feedbackUp + r.signals.feedbackDown > 0).length / rows.length)} sub="of conversations" />
            <Stat label="Behavior vs LLM judgment" value={corr == null ? '—' : `r = ${corr.toFixed(2)}`} sub={`${analyzed.length} analyzed conversations`} />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="From visit to useful answer">
              <Bars rows={funnel.map((s, i) => ({ ...s, sub: i ? pct(s.value / Math.max(1, funnel[0].value)) : undefined }))} format="int" max={funnel[0].value} />
              <p className="mt-4 text-[12.5px] text-ink-3">Sessions. “Acted on a reply” means the customer copied it, followed a link in it, added to cart, ordered or started a return afterwards.</p>
            </Panel>
            <Panel title="After the conversation">
              <Bars rows={after.map((a) => ({ ...a, color: 'var(--color-aqua)' }))} format="int" max={rows.length} />
              <p className="mt-4 text-[12.5px] text-ink-3">Conversations, out of {rows.length}.</p>
            </Panel>
          </div>

          <Panel title="Resolution rate with and without each behavior">
            {analyzed.length < 3 ? (
              <p className="text-ink-2">Analyze a few conversations to compare outcomes.</p>
            ) : (
              <>
                <DotCompare rows={impacts.filter((i) => i.a != null)} aLabel="With the behavior" bLabel="Without" />
                {impacts.some((i) => i.a == null) && (
                  <p className="mt-3 text-[12.5px] text-ink-3">
                    Not seen yet: {impacts.filter((i) => i.a == null).map((i) => i.label.toLowerCase()).join(', ')}.
                  </p>
                )}
              </>
            )}
          </Panel>

          <Panel title="Behavior score by LLM-judged satisfaction">
            <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
              <Columns data={bySat} ariaLabel="Average behavior score for each satisfaction level" format="score" color="var(--color-brand)" />
              <div className="text-[13px] leading-relaxed text-ink-2">
                <p>
                  The behavior score is computed from what the customer did: rephrasing, asking for a person, leaving, copying, buying. It uses no model calls, so it covers every conversation instantly.
                </p>
                <p className="mt-2">
                  When it rises with the LLM’s satisfaction rating, the two measures agree and the score can stand in for the judge on unanalyzed traffic. Satisfaction levels are on the horizontal axis.
                </p>
              </div>
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
