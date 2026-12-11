import Link from 'next/link';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { ActionButton, Expand, Filters } from '@/components/client';
import { Bars } from '@/components/charts-static';
import { Empty, PageHeader, Panel, pct } from '@/components/ui';
import { conversations, countBy, failureModes, isResolved, parseFilters } from '@/lib/queries';
import { FAILURE_MODES, INTENTS, OUTCOMES, ROOT_CAUSES, label } from '@/lib/taxonomy';

export const metadata: Metadata = { title: 'Insights' };
export const dynamic = 'force-dynamic';

export default async function Insights({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const f = parseFilters(await searchParams);
  const rows = conversations(f);
  const analyzed = rows.filter((r) => r.analysis);
  const modes = failureModes(rows);
  const causes = countBy(
    analyzed.filter((r) => r.analysis!.root_cause !== 'none'),
    (r) => r.analysis!.root_cause,
  );
  const intents = countBy(analyzed, (r) => r.analysis!.intent);
  const outcomeKeys = Object.keys(OUTCOMES);
  const fixes = analyzed.filter((r) => r.analysis!.prompt_fix).slice(0, 12);
  const qs = `range=${f.range}&traffic=${f.traffic}`;

  return (
    <>
      <PageHeader
        title="Insights"
        description={`Patterns across ${analyzed.length} analyzed conversations. Each finding links to the conversations behind it.`}
        actions={
          <Suspense>
            <Filters />
          </Suspense>
        }
      />
      {analyzed.length === 0 ? (
        <Empty title="Nothing analyzed yet">Run analysis from the Overview to find patterns.</Empty>
      ) : (
        <div className="space-y-5">
          <Panel
            title="Where the assistant falls short"
            action={
              <ActionButton url="/api/prompts/suggest" body={{ range: f.range, traffic: f.traffic }} variant="primary" pendingLabel="Drafting candidates…" redirectTo="/prompts">
                Draft prompt changes from these
              </ActionButton>
            }
            pad={false}
          >
            <ul className="divide-y divide-line-2">
              {modes.map((m) => (
                <li key={m.code} id={m.code} className="px-4 py-3">
                  <Expand
                    summary={
                      <span className="grid flex-1 grid-cols-[1fr_auto] items-center gap-4 sm:grid-cols-[minmax(200px,1fr)_160px_200px]">
                        <span className="font-medium">{label(FAILURE_MODES, m.code)}</span>
                        <span className="num text-[13px] text-ink-2">
                          {m.count} conversation{m.count === 1 ? '' : 's'}, {pct(m.share)}
                        </span>
                        <span className="num hidden text-[13px] text-ink-2 sm:block">
                          {pct(m.resolutionRate)} resolved <span className="text-ink-3">vs {pct(m.baseResolution)} overall</span>
                        </span>
                      </span>
                    }
                  >
                    <ul className="space-y-2">
                      {m.examples.map((e) => (
                        <li key={e.conversationId} className="text-[13px]">
                          <Link href={`/conversations/${e.conversationId}`} className="text-control hover:underline">
                            Open conversation
                          </Link>
                          <span className="ml-2 text-ink-2">{e.detail}</span>
                        </li>
                      ))}
                    </ul>
                    <Link href={`/conversations?failure=${m.code}&${qs}`} className="mt-2 inline-block text-[12.5px] text-control hover:underline">
                      All {m.count} conversations
                    </Link>
                  </Expand>
                </li>
              ))}
              {modes.length === 0 && <li className="px-4 py-6 text-ink-2">No failures found in analyzed conversations.</li>}
            </ul>
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Root causes">
              <Bars rows={causes.map((c) => ({ label: label(ROOT_CAUSES, c.key), value: c.count }))} format="int" color="var(--color-brand)" />
              <p className="mt-4 text-[12.5px] text-ink-3">Prompt instructions can be fixed with a prompt change. Missing knowledge and tool gaps need new data or tools.</p>
            </Panel>
            <Panel title="Outcome by intent" pad={false}>
              <table className="w-full text-[13px]">
                <thead className="text-[12px] text-ink-3">
                  <tr className="border-b border-line-2">
                    <th className="px-4 py-2 text-left font-medium">Intent</th>
                    {outcomeKeys.map((o) => (
                      <th key={o} className="px-2 py-2 text-right font-medium">
                        {label(OUTCOMES, o)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {intents.map((i) => {
                    const g = analyzed.filter((r) => r.analysis!.intent === i.key);
                    return (
                      <tr key={i.key} className="border-b border-line-2 last:border-0">
                        <td className="px-4 py-2">
                          <Link href={`/conversations?intent=${i.key}&${qs}`} className="hover:underline">
                            {label(INTENTS, i.key)}
                          </Link>
                          <span className="ml-1 text-ink-3">{g.length}</span>
                        </td>
                        {outcomeKeys.map((o) => {
                          const n = g.filter((r) => r.analysis!.outcome === o).length;
                          const share = g.length ? n / g.length : 0;
                          return (
                            <td key={o} className="num px-2 py-2 text-right">
                              <span
                                className="inline-block min-w-9 rounded px-1.5 py-0.5"
                                style={{ background: n ? `rgba(42,120,214,${0.08 + share * 0.5})` : 'transparent', color: share > 0.6 ? '#fff' : undefined }}
                                title={`${n} of ${g.length}`}
                              >
                                {n || '–'}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="px-4 py-3 text-[12.5px] text-ink-3">
                Resolution overall: {pct(analyzed.filter(isResolved).length / analyzed.length)}. Shading shows share of the intent’s conversations.
              </p>
            </Panel>
          </div>

          <Panel title="Instructions reviewers would add" pad={false}>
            <ul className="divide-y divide-line-2">
              {fixes.map((r) => (
                <li key={r.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[1fr_auto] sm:gap-4">
                  <p className="text-[13.5px]">{r.analysis!.prompt_fix}</p>
                  <Link href={`/conversations/${r.id}`} className="text-[12.5px] whitespace-nowrap text-control hover:underline">
                    {label(FAILURE_MODES, r.analysis!.failure_modes[0]?.code)}
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </>
  );
}
