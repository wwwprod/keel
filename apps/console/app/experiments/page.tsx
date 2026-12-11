import Link from 'next/link';
import type { Metadata } from 'next';
import { Empty, PageHeader, Tag, clock, pct } from '@/components/ui';
import { experimentResults, listExperiments } from '@/lib/experiments';
import { getVersion } from '@/lib/prompts';
import { METRICS, label } from '@/lib/taxonomy';

export const metadata: Metadata = { title: 'Experiments' };
export const dynamic = 'force-dynamic';

export default function Experiments() {
  const list = listExperiments();
  return (
    <>
      <PageHeader title="Experiments" description="A/B tests between the live prompt and a candidate. Sessions are assigned to an arm once and stay there." />
      {list.length === 0 ? (
        <Empty title="No experiments yet">
          Start one from a candidate on the <Link href="/prompts" className="text-control underline">Prompts</Link> page.
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border border-line bg-panel">
          <table className="w-full text-[13px]">
            <thead className="border-b border-line text-[12px] text-ink-3">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium">Experiment</th>
                <th className="px-3 py-2.5 text-left font-medium">Status</th>
                <th className="px-3 py-2.5 text-left font-medium">Primary metric</th>
                <th className="px-3 py-2.5 text-right font-medium">Control</th>
                <th className="px-3 py-2.5 text-right font-medium">Treatment</th>
                <th className="px-4 py-2.5 text-right font-medium">Started</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-2">
              {list.map((e) => {
                const r = experimentResults(e.id);
                const c = getVersion(e.control_version_id);
                const t = getVersion(e.treatment_version_id);
                return (
                  <tr key={e.id} className="hover:bg-line-2/40">
                    <td className="px-4 py-3">
                      <Link href={`/experiments/${e.id}`} className="font-medium hover:underline">{e.name}</Link>
                      <div className="text-[12px] text-ink-3">v{c?.version} vs v{t?.version}, {Math.round(e.treatment_share * 100)}% to treatment</div>
                    </td>
                    <td className="px-3 py-3"><Tag tone={e.status === 'running' ? 'brand' : e.status === 'shipped' ? 'good' : 'neutral'}>{e.status === 'running' ? 'Running' : e.status === 'shipped' ? 'Shipped' : 'Stopped'}</Tag></td>
                    <td className="px-3 py-3">{label(METRICS, e.primary_metric)}</td>
                    <td className="num px-3 py-3 text-right">{r.control.conversations} conv, {pct(r.control.analyzed ? r.control.resolved / r.control.analyzed : null)}</td>
                    <td className="num px-3 py-3 text-right">{r.treatment.conversations} conv, {pct(r.treatment.analyzed ? r.treatment.resolved / r.treatment.analyzed : null)}</td>
                    <td className="px-4 py-3 text-right text-ink-2">{clock(e.started_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
