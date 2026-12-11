import Link from 'next/link';
import type { Metadata } from 'next';
import { ActionButton } from '@/components/client';
import { Empty, PageHeader, Panel, Tag, ago, pct } from '@/components/ui';
import { listExperiments, runningExperiment } from '@/lib/experiments';
import { getPrompt, versions } from '@/lib/prompts';
import { conversations, isResolved, mean } from '@/lib/queries';
import { replaysFor } from '@/lib/replay';
import { METRICS, label } from '@/lib/taxonomy';

export const metadata: Metadata = { title: 'Prompts' };
export const dynamic = 'force-dynamic';

const plainMetrics = (t: string) => Object.entries(METRICS).reduce((acc, [k, v]) => acc.replaceAll(k, v.toLowerCase()), t);

export default async function Prompts() {
  const prompt = getPrompt('support-agent');
  const all = versions(prompt.id);
  const live = all.find((v) => v.id === prompt.active_version_id)!;
  const drafts = all.filter((v) => v.status === 'draft');
  const running = runningExperiment(prompt.id);
  const experiments = listExperiments();
  const rows = conversations({ range: 'all', traffic: 'all' });

  const statsFor = (id: string) => {
    const g = rows.filter((r) => r.promptVersionId === id);
    const a = g.filter((r) => r.analysis);
    return {
      n: g.length,
      resolved: a.length ? a.filter(isResolved).length / a.length : null,
      sat: a.length ? mean(a.map((r) => r.analysis!.satisfaction)) : null,
      handoff: g.length ? g.filter((r) => r.signals.handoffRequested).length / g.length : null,
    };
  };

  return (
    <>
      <PageHeader
        title="Support assistant prompt"
        description={`Slug support-agent, model ${prompt.model}. The store fetches the live version (or its experiment arm) through the SDK on every conversation.`}
        actions={
          <>
            <Link data-action href="/prompts/new" className="rounded-md border border-line bg-panel px-3 py-1.5 text-[13px] font-medium hover:bg-line-2">
              Write a version
            </Link>
            <ActionButton url="/api/prompts/suggest" body={{ range: 'all', traffic: 'all' }} variant="primary" pendingLabel="Drafting candidates…">
              Draft changes from insights
            </ActionButton>
          </>
        }
      />

      <div className="space-y-5">
        <Panel
          title={
            <span>
              Live: v{live.version} <span className="font-normal text-ink-3">{live.title}</span>
            </span>
          }
          action={running && <Link href={`/experiments/${running.id}`} className="text-[12.5px] text-control hover:underline">Experiment running</Link>}
        >
          <details>
            <summary className="cursor-pointer text-[13px] text-ink-2">Show prompt ({live.content.length.toLocaleString()} characters)</summary>
            <div className="prompt-text mt-3 max-h-[420px] overflow-auto rounded-md bg-line-2/60 p-3">{live.content}</div>
          </details>
        </Panel>

        <section>
          <h2 className="mb-3 text-[15px] font-semibold">Candidates</h2>
          {drafts.length === 0 ? (
            <Empty title="No candidates yet">Draft changes from insights, or write a version yourself. Candidates can be replayed on past failures before you A/B test them.</Empty>
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              {drafts.map((v) => {
                const reps = replaysFor(v.id);
                const latest = reps[0]?.summary;
                const inExperiment = experiments.find((e) => e.treatment_version_id === v.id);
                return (
                  <article key={v.id} className="flex flex-col rounded-lg border border-line bg-panel">
                    <header className="flex items-start justify-between gap-3 border-b border-line-2 px-4 py-3">
                      <div>
                        <Link href={`/prompts/${v.id}`} className="font-semibold hover:underline">
                          v{v.version}: {v.title}
                        </Link>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          <Tag tone={v.change_type === 'tool' ? 'warn' : 'brand'}>{v.change_type === 'tool' ? 'Tool change' : 'Prompt change'}</Tag>
                          <Tag>{v.source_conversation_id ? 'Drafted from a finding' : v.origin === 'suggested' ? 'Drafted from insights' : 'Written by hand'}</Tag>
                          {v.target_metric && <Tag>Target: {label(METRICS, v.target_metric)}</Tag>}
                          <span className="text-[12px] text-ink-3">{ago(v.created_at)}</span>
                        </div>
                      </div>
                    </header>
                    <div className="flex-1 space-y-3 px-4 py-3 text-[13.5px]">
                      {v.hypothesis && <p>{plainMetrics(v.hypothesis)}</p>}
                      {v.changes.length > 0 && (
                        <ul className="list-disc space-y-1 pl-5 text-ink-2">
                          {v.changes.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      )}
                      {v.source_conversation_id && v.source_finding && (
                        <p className="text-[12.5px] text-ink-3">
                          From the finding{' '}
                          <Link href={`/conversations/${v.source_conversation_id}#finding-${v.source_finding.index}`} className="text-control hover:underline">
                            “{v.source_finding.title}”
                          </Link>
                        </p>
                      )}
                      {v.evidence.length > 0 && !v.source_conversation_id && (
                        <p className="text-[12.5px] text-ink-3">
                          Based on{' '}
                          {v.evidence.slice(0, 5).map((id, i) => (
                            <span key={id}>
                              {i > 0 && ', '}
                              <Link href={`/conversations/${id}`} className="text-control hover:underline">
                                conversation {i + 1}
                              </Link>
                            </span>
                          ))}
                          {v.evidence.length > 5 && ` and ${v.evidence.length - 5} more`}
                        </p>
                      )}
                      {latest && (
                        <div className="rounded-md bg-line-2/70 px-3 py-2 text-[13px]">
                          <span className="font-medium">{reps[0].conversation_id ? `Same-case replay, ${latest.cases} samples` : `Replay on ${latest.cases} past failures`} (dry run):</span> judge preferred the candidate in {latest.candidate}, baseline in {latest.baseline}
                          {latest.tie ? `, tie in ${latest.tie}` : ''}.{' '}
                          <Link href={`/prompts/${v.id}#replay`} className="text-control hover:underline">
                            See replies
                          </Link>
                        </div>
                      )}
                    </div>
                    <footer className="flex flex-wrap items-start justify-end gap-2 border-t border-line-2 px-4 py-3">
                      <Link href={`/prompts/${v.id}`} className="rounded-md px-3 py-1.5 text-[13px] text-ink-2 hover:text-ink">
                        Compare
                      </Link>
                      {!process.env.KEEL_RECORDED && (
                        <ActionButton
                          url={`/api/prompts/versions/${v.id}/replay`}
                          body={v.source_conversation_id ? { conversationId: v.source_conversation_id, samples: 5 } : {}}
                          pendingLabel="Replaying…"
                        >
                          {latest ? 'Replay again' : v.source_conversation_id ? 'Replay this case' : 'Replay on past failures'}
                        </ActionButton>
                      )}
                      {inExperiment ? (
                        <Link href={`/experiments/${inExperiment.id}`} className="rounded-md border border-line px-3 py-1.5 text-[13px] font-medium hover:bg-line-2">
                          View experiment
                        </Link>
                      ) : (
                        !running && !process.env.KEEL_RECORDED && (
                          <ActionButton url="/api/experiments" body={{ versionId: v.id, share: 0.5 }} variant="primary" pendingLabel="Starting…" redirectTo="/experiments/:id">
                            Start A/B test
                          </ActionButton>
                        )
                      )}
                    </footer>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <Panel title="Version history" pad={false}>
          <table className="w-full text-[13px]">
            <thead className="border-b border-line-2 text-[12px] text-ink-3">
              <tr>
                <th className="px-4 py-2 text-left font-medium">Version</th>
                <th className="px-3 py-2 text-left font-medium">Status</th>
                <th className="px-3 py-2 text-right font-medium">Conversations</th>
                <th className="px-3 py-2 text-right font-medium">Resolved</th>
                <th className="px-3 py-2 text-right font-medium">Satisfaction</th>
                <th className="px-4 py-2 text-right font-medium">Asked for a person</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-2">
              {all.map((v) => {
                const s = statsFor(v.id);
                return (
                  <tr key={v.id}>
                    <td className="px-4 py-2.5">
                      <Link href={`/prompts/${v.id}`} className="hover:underline">
                        v{v.version} {v.title}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">
                      <Tag tone={v.status === 'live' ? 'good' : v.status === 'draft' ? 'brand' : 'neutral'}>{v.status === 'live' ? 'Live' : v.status === 'draft' ? 'Candidate' : 'Archived'}</Tag>
                    </td>
                    <td className="num px-3 py-2.5 text-right">{s.n}</td>
                    <td className="num px-3 py-2.5 text-right">{pct(s.resolved)}</td>
                    <td className="num px-3 py-2.5 text-right">{s.sat == null ? '—' : s.sat.toFixed(1)}</td>
                    <td className="num px-4 py-2.5 text-right">{pct(s.handoff)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      </div>
    </>
  );
}
