import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ActionButton } from '@/components/client';
import { Interval } from '@/components/charts-static';
import { Delta, OutcomeBadge, PageHeader, Panel, Tag, clock, ms, pct, usd } from '@/components/ui';
import { assignmentCheck, experimentResults, getExperiment } from '@/lib/experiments';
import { getVersion } from '@/lib/prompts';
import { METRICS, label } from '@/lib/taxonomy';
import type { MeanTest, ProportionTest } from '@/lib/stats';

export const metadata: Metadata = { title: 'Experiment' };
export const dynamic = 'force-dynamic';

type Row = {
  key: keyof typeof METRICS;
  control: string;
  treatment: string;
  test: ProportionTest | MeanTest | null;
  kind: 'rate' | 'mean';
  lowerIsBetter?: boolean;
  scale: number;
};

export default async function ExperimentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const e = getExperiment(id);
  if (!e) notFound();
  const r = experimentResults(id);
  const cv = getVersion(e.control_version_id)!;
  const tv = getVersion(e.treatment_version_id)!;
  const C = r.control;
  const T = r.treatment;
  const rate = (x: number, n: number) => (n ? `${pct(x / n)} (${x}/${n})` : '—');
  const check = assignmentCheck(id);
  const srm = check.z != null && Math.abs(check.z) > 3;

  const rows: Row[] = [
    { key: 'resolution_rate', control: rate(C.resolved, C.analyzed), treatment: rate(T.resolved, T.analyzed), test: r.tests.resolution_rate, kind: 'rate', scale: 0.5 },
    { key: 'satisfaction', control: C.satisfaction?.toFixed(2) ?? '—', treatment: T.satisfaction?.toFixed(2) ?? '—', test: r.tests.satisfaction, kind: 'mean', scale: 2 },
    { key: 'implicit_score', control: C.implicitScore.toFixed(0), treatment: T.implicitScore.toFixed(0), test: r.tests.implicit_score, kind: 'mean', scale: 30 },
    { key: 'rephrase_rate', control: rate(C.rephrases, C.conversations), treatment: rate(T.rephrases, T.conversations), test: r.tests.rephrase_rate, kind: 'rate', lowerIsBetter: true, scale: 0.5 },
    { key: 'handoff_rate', control: rate(C.handoffs, C.conversations), treatment: rate(T.handoffs, T.conversations), test: r.tests.handoff_rate, kind: 'rate', lowerIsBetter: true, scale: 0.5 },
    { key: 'silent_exit_rate', control: rate(C.silentExits, C.conversations), treatment: rate(T.silentExits, T.conversations), test: r.tests.silent_exit_rate, kind: 'rate', lowerIsBetter: true, scale: 0.5 },
  ];
  const primary = rows.find((x) => x.key === e.primary_metric) ?? rows[0];
  const pt = primary.test;
  const n = Math.min(C.analyzed, T.analyzed);
  // Below ~30 analyzed conversations per arm, or below the size needed for a 10-point change, a result is not trustworthy either way.
  const small = n < 30 || (r.neededPerArm != null && n < r.neededPerArm);
  const significant = pt && pt.pValue < 0.05 && !srm;
  const better = pt && (primary.lowerIsBetter ? pt.diff < 0 : pt.diff > 0);
  const verdict = !pt
    ? 'Waiting for analyzed conversations in both arms.'
    : srm
      ? 'Assignment looks broken (see the assignment check below), so the results are not trustworthy.'
    : small && !significant
      ? `Inconclusive: ${n} analyzed conversations in the smaller arm is too few to tell the versions apart (p = ${pt.pValue.toFixed(2)}).${r.neededPerArm ? ` About ${r.neededPerArm} per arm are needed to detect a 10-point change in resolution.` : ''}`
    : significant
      ? better
        ? `Treatment is better on ${label(METRICS, primary.key).toLowerCase()} (p = ${pt.pValue.toFixed(3)}).`
        : `Treatment is worse on ${label(METRICS, primary.key).toLowerCase()} (p = ${pt.pValue.toFixed(3)}).`
      : `No significant difference yet (p = ${pt.pValue.toFixed(2)}). ${r.neededPerArm ? `About ${r.neededPerArm} analyzed conversations per arm are needed to detect a 10-point change; you have ${n}.` : ''}`;

  return (
    <>
      <div className="mb-1 text-[12.5px] text-ink-3">
        <Link href="/experiments" className="hover:text-ink">Experiments</Link>
      </div>
      <PageHeader
        title={e.name}
        description={`Started ${clock(e.started_at)}. ${Math.round(e.treatment_share * 100)}% of new sessions get the treatment.`}
        actions={
          e.status === 'running' ? (
            <>
              <ActionButton url={`/api/experiments/${e.id}/end`} body={{ decision: 'stop' }} confirm="Stop and keep control?">
                Stop, keep v{cv.version}
              </ActionButton>
              <ActionButton url={`/api/experiments/${e.id}/end`} body={{ decision: 'ship' }} variant="primary" confirm={`Ship v${tv.version} to everyone?`}>
                Ship v{tv.version}
              </ActionButton>
            </>
          ) : (
            <Tag tone={e.status === 'shipped' ? 'good' : 'neutral'}>{e.decision}</Tag>
          )
        }
      />

      <div className="space-y-5">
        <div className={`rounded-lg border px-4 py-3 ${significant ? (better ? 'border-good/30 bg-good/5' : 'border-critical/30 bg-critical/5') : 'border-line bg-panel'}`}>
          <p className="flex flex-wrap items-center gap-2 font-medium">
            {pt && !significant && <Tag tone="warn">Inconclusive</Tag>}
            {significant && small && <Tag tone="warn">Small sample</Tag>}
            {verdict}
          </p>
          {significant && small && (
            <p className="mt-1 text-[12.5px] text-warn-ink">The p-value is below 0.05, but with {n} analyzed conversations per arm the estimate is unstable. Keep the test running before shipping.</p>
          )}
          <p className="mt-1 text-[12.5px] text-ink-2">
            Primary metric: {label(METRICS, primary.key)}. Control v{cv.version} ({cv.title}) vs treatment v{tv.version} ({tv.title}). Tests are two-sided: proportions use a two-proportion z-test, scores use Welch’s t-test.
          </p>
        </div>

        <Panel title="Assignment check" action={<span className="text-[12px] text-ink-3">From logged messages, not from the config</span>}>
          <div className="grid gap-4 text-[13px] sm:grid-cols-3">
            <div>
              <div className="text-[12px] text-ink-3">Sessions per arm</div>
              <div className="num mt-0.5">
                Control {check.sessions.control} · Treatment {check.sessions.treatment}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-ink-3">Treatment share</div>
              <div className={`num mt-0.5 ${srm ? 'text-critical-ink' : ''}`}>
                {check.observedShare == null ? '—' : pct(check.observedShare)} observed, {pct(check.expectedShare)} configured
                {check.z != null && <span className="text-ink-3"> (z = {check.z.toFixed(1)})</span>}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-ink-3">Sessions that saw both versions</div>
              <div className={`num mt-0.5 ${check.mixed ? 'text-critical-ink' : 'text-good-ink'}`}>{check.mixed === 0 ? '0 (sticky per session)' : `${check.mixed}: excluded from the counts`}</div>
            </div>
          </div>
          <p className="mt-3 text-[12.5px] text-ink-2">
            Traffic in each arm: control {fmtMix(check.traffic.control)}; treatment {fmtMix(check.traffic.treatment)}. Simulated sessions are model-driven shoppers, not customers; filter them out with the
            traffic switch on the Conversations page when judging real impact.
          </p>
        </Panel>

        <Panel title="Results" pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-[13px]">
              <thead className="border-b border-line-2 text-[12px] text-ink-3">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Metric</th>
                  <th className="px-3 py-2.5 text-right font-medium"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-control" />Control v{cv.version}</span></th>
                  <th className="px-3 py-2.5 text-right font-medium"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-treatment" />Treatment v{tv.version}</span></th>
                  <th className="px-3 py-2.5 text-right font-medium">Difference</th>
                  <th className="w-[220px] px-3 py-2.5 text-left font-medium">95% interval</th>
                  <th className="px-4 py-2.5 text-right font-medium">p</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-2">
                {rows.map((x) => (
                  <tr key={x.key} className={x.key === primary.key ? 'bg-brand-soft/40' : ''}>
                    <td className="px-4 py-2.5">{label(METRICS, x.key)}{x.key === primary.key && <span className="ml-2 text-[11.5px] text-brand">primary</span>}</td>
                    <td className="num px-3 py-2.5 text-right">{x.control}</td>
                    <td className="num px-3 py-2.5 text-right">{x.treatment}</td>
                    <td className="px-3 py-2.5 text-right">
                      {x.test ? <Delta value={x.kind === 'rate' ? x.test.diff * 100 : x.test.diff} digits={x.kind === 'rate' ? 0 : 2} unit={x.kind === 'rate' ? 'pts' : ''} invert={x.lowerIsBetter} /> : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      {x.test ? <Interval diff={x.test.diff} lo={x.test.ciLow} hi={x.test.ciHigh} scale={x.scale} invert={x.lowerIsBetter} unit={x.kind === 'rate' ? '' : ''} /> : <span className="text-ink-3">Not enough data</span>}
                    </td>
                    <td className="num px-4 py-2.5 text-right">{x.test ? x.test.pValue.toFixed(3) : '—'}</td>
                  </tr>
                ))}
                <tr>
                  <td className="px-4 py-2.5">Conversations (analyzed)</td>
                  <td className="num px-3 py-2.5 text-right">{C.conversations} ({C.analyzed})</td>
                  <td className="num px-3 py-2.5 text-right">{T.conversations} ({T.analyzed})</td>
                  <td colSpan={3} />
                </tr>
                <tr>
                  <td className="px-4 py-2.5">Cost per conversation</td>
                  <td className="num px-3 py-2.5 text-right">{usd(C.costPerConversation)}</td>
                  <td className="num px-3 py-2.5 text-right">{usd(T.costPerConversation)}</td>
                  <td colSpan={3} />
                </tr>
                <tr>
                  <td className="px-4 py-2.5">Model latency per call</td>
                  <td className="num px-3 py-2.5 text-right">{ms(C.avgLatencyMs)}</td>
                  <td className="num px-3 py-2.5 text-right">{ms(T.avgLatencyMs)}</td>
                  <td colSpan={3} />
                </tr>
              </tbody>
            </table>
          </div>
          <p className="border-t border-line-2 px-4 py-2.5 text-[12px] text-ink-3">
            Counts in brackets are numerator/denominator. Resolution uses analyzed conversations; behavior rates use all conversations. Green intervals sit entirely on the better side of zero, red on the worse
            side. Differences are in percentage points. Conversations are grouped by session, so repeated chats from one shopper are not independent.
          </p>
        </Panel>

        <Panel title="Conversations in this experiment" pad={false}>
          <ul className="divide-y divide-line-2">
            {r.rows.slice(0, 30).map((c) => (
              <li key={c.id}>
                <Link href={`/conversations/${c.id}`} className="grid grid-cols-[90px_1fr_auto] items-center gap-3 px-4 py-2.5 hover:bg-line-2/40">
                  <Tag tone={c.variant === 'treatment' ? 'treatment' : 'control'}>{c.variant === 'treatment' ? 'Treatment' : 'Control'}</Tag>
                  <span className="truncate">{c.analysis?.summary ?? c.firstMessage}</span>
                  <OutcomeBadge outcome={c.analysis?.outcome} />
                </Link>
              </li>
            ))}
            {r.rows.length === 0 && <li className="px-4 py-6 text-ink-2">No conversations yet. New sessions on the store are assigned as they arrive.</li>}
          </ul>
        </Panel>
      </div>
    </>
  );
}

function fmtMix(m: Record<string, number>) {
  const e = Object.entries(m);
  return e.length ? e.map(([k, v]) => `${v} ${k}`).join(', ') : 'none';
}
