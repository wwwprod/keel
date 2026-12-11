import Link from 'next/link';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Filters } from '@/components/client';
import { Empty, OutcomeBadge, PageHeader, Score, Tag, TrafficTag, VariantTag, ago, usd } from '@/components/ui';
import { analysisJobs } from '@/lib/analysis';
import { conversations, parseFilters, type ConversationRow } from '@/lib/queries';
import { INTENTS, OUTCOMES, label } from '@/lib/taxonomy';

export const metadata: Metadata = { title: 'Conversations' };
export const dynamic = 'force-dynamic';

const SIGNAL_FILTERS: Record<string, { label: string; test: (r: ConversationRow) => boolean }> = {
  rephrased: { label: 'Rephrased or corrected', test: (r) => r.signals.rephrases + r.signals.corrections > 0 },
  handoff: { label: 'Asked for a person', test: (r) => r.signals.handoffRequested },
  silent: { label: 'Left after a reply', test: (r) => r.signals.silentExit },
  acted: { label: 'Acted on the answer', test: (r) => r.signals.converted || r.signals.returnStarted || r.signals.linkClicks + r.signals.copies > 0 },
  feedback: { label: 'Gave a rating', test: (r) => r.signals.feedbackUp + r.signals.feedbackDown > 0 },
};

function SignalIcons({ r }: { r: ConversationRow }) {
  const s = r.signals;
  return (
    <span className="flex flex-wrap gap-1">
      {s.rephrases + s.corrections > 0 && <Tag tone="warn" title="Rephrased or corrected the assistant">Rephrased {s.rephrases + s.corrections}</Tag>}
      {s.handoffRequested && <Tag tone="bad" title="Asked for a person">Person</Tag>}
      {s.silentExit && <Tag tone="bad" title="Left right after a reply without acting">Left</Tag>}
      {(s.converted || s.returnStarted) && <Tag tone="good" title="Added to cart, ordered or started a return">{s.returnStarted ? 'Return' : 'Cart'}</Tag>}
      {s.linkClicks + s.copies > 0 && <Tag tone="good" title="Followed a link or copied the answer">Used answer</Tag>}
      {s.feedbackDown > 0 && <Tag tone="bad">Rated down</Tag>}
      {s.feedbackUp > 0 && <Tag tone="good">Rated up</Tag>}
    </span>
  );
}

function JobState({ job }: { job?: { status: string; reason: string | null } }) {
  if (job?.status === 'running') return <Tag tone="brand">Reviewing…</Tag>;
  if (job?.status === 'failed') return <Tag tone="bad" title={job.reason ?? ''}>Review failed</Tag>;
  if (job?.status === 'skipped') return <Tag tone="warn" title={job.reason ?? ''}>Auto-review skipped</Tag>;
  return <span className="text-[12px] text-ink-3">Not reviewed yet</span>;
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} className={`rounded-full border px-2.5 py-1 text-[12.5px] ${active ? 'border-ink bg-ink text-white' : 'border-line bg-panel text-ink-2 hover:text-ink'}`}>
      {children}
    </Link>
  );
}

export default async function Conversations({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const f = parseFilters(sp);
  let rows = conversations(f);
  const all = rows.length;
  const jobs = analysisJobs();
  if (sp.outcome) rows = rows.filter((r) => (sp.outcome === 'pending' ? !r.analysis : r.analysis?.outcome === sp.outcome));
  if (sp.intent) rows = rows.filter((r) => r.analysis?.intent === sp.intent);
  if (sp.signal && SIGNAL_FILTERS[sp.signal]) rows = rows.filter(SIGNAL_FILTERS[sp.signal].test);
  if (sp.variant) rows = rows.filter((r) => r.variant === sp.variant || `v${r.promptVersion}` === sp.variant);
  if (sp.failure) rows = rows.filter((r) => r.analysis?.failure_modes.some((m) => m.code === sp.failure));

  const link = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === 'string') as Array<[string, string]>);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || next.get(k) === v) next.delete(k);
      else next.set(k, v);
    }
    return `/conversations?${next}`;
  };

  return (
    <>
      <PageHeader
        title="Conversations"
        description={`${rows.length} of ${all} conversations`}
        actions={
          <Suspense>
            <Filters />
          </Suspense>
        }
      />
      <div className="mb-4 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 w-16 text-[12.5px] text-ink-3">Outcome</span>
          {Object.entries(OUTCOMES).map(([k, v]) => (
            <Chip key={k} href={link({ outcome: k })} active={sp.outcome === k}>
              {v}
            </Chip>
          ))}
          <Chip href={link({ outcome: 'pending' })} active={sp.outcome === 'pending'}>
            Not analyzed
          </Chip>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 w-16 text-[12.5px] text-ink-3">Behavior</span>
          {Object.entries(SIGNAL_FILTERS).map(([k, v]) => (
            <Chip key={k} href={link({ signal: k })} active={sp.signal === k}>
              {v.label}
            </Chip>
          ))}
        </div>
        {(sp.intent || sp.variant || sp.failure) && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 w-16 text-[12.5px] text-ink-3">Also</span>
            {sp.intent && <Chip href={link({ intent: null })} active>{label(INTENTS, sp.intent)} ✕</Chip>}
            {sp.variant && <Chip href={link({ variant: null })} active>{sp.variant} ✕</Chip>}
            {sp.failure && <Chip href={link({ failure: null })} active>{sp.failure.replace(/_/g, ' ')} ✕</Chip>}
          </div>
        )}
      </div>

      {all === 0 ? (
        <Empty title="No conversations in this range">
          Open the store (http://localhost:3000), sign in as Maya and ask the support assistant something. The conversation shows up here within a few seconds, tagged Live. Or widen the range to All.
        </Empty>
      ) : rows.length === 0 ? (
        <Empty title="No conversations match these filters" />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-panel">
          <table className="w-full min-w-[960px] text-left">
            <thead className="border-b border-line text-[12px] text-ink-3">
              <tr>
                <th className="px-4 py-2.5 font-medium">Conversation</th>
                <th className="px-3 py-2.5 font-medium">Intent</th>
                <th className="px-3 py-2.5 font-medium">Outcome</th>
                <th className="px-3 py-2.5 font-medium">Satisfaction</th>
                <th className="px-3 py-2.5 font-medium">Behavior</th>
                <th className="px-3 py-2.5 font-medium">Prompt</th>
                <th className="px-3 py-2.5 text-right font-medium">Turns</th>
                <th className="px-4 py-2.5 text-right font-medium">Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-2">
              {rows.map((r) => (
                <tr key={r.id} className="align-top hover:bg-line-2/40">
                  <td className="max-w-[360px] px-4 py-3">
                    <Link href={`/conversations/${r.id}`} className="block">
                      <span className="line-clamp-1 font-medium hover:underline">{r.firstMessage}</span>
                      <span className="mt-1 flex items-center gap-2 text-[12px] text-ink-3">
                        <TrafficTag traffic={r.traffic} />
                        {ago(r.startedAt)}
                      </span>
                    </Link>
                  </td>
                  <td className="px-3 py-3 text-[13px]">{r.analysis ? label(INTENTS, r.analysis.intent) : <span className="text-ink-3">—</span>}</td>
                  <td className="px-3 py-3">
                    {r.analysis ? (
                      <span className="flex flex-col items-start gap-1">
                        <OutcomeBadge outcome={r.analysis.outcome} />
                        {(r.analysis.findings ?? []).some((x) => x.kind === 'capability_gap') && <Tag tone="warn">Missing capability</Tag>}
                        {(r.analysis.findings ?? []).some((x) => x.kind === 'capability_misuse') && <Tag tone="bad">Capability used badly</Tag>}
                      </span>
                    ) : (
                      <JobState job={jobs.get(r.id)} />
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <Score value={r.analysis?.satisfaction} />
                  </td>
                  <td className="px-3 py-3">
                    <SignalIcons r={r} />
                  </td>
                  <td className="px-3 py-3">
                    <VariantTag variant={r.variant} version={r.promptVersion} />
                  </td>
                  <td className="num px-3 py-3 text-right text-[13px]">{r.signals.userTurns}</td>
                  <td className="num px-4 py-3 text-right text-[13px]">{usd(r.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
