import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ActionButton } from '@/components/client';
import { PageHeader, Panel, Tag, clock } from '@/components/ui';
import { runningExperiment } from '@/lib/experiments';
import { getPrompt, getVersion, lineDiff, type PromptVersion } from '@/lib/prompts';
import { replaysFor, type ReplayCase, type ReplayRun, type ToolRun } from '@/lib/replay';
import { FINDING_KINDS, METRICS, label } from '@/lib/taxonomy';
import { enabledTools, toolInfo } from '@/lib/tool-catalog';

export const metadata: Metadata = { title: 'Candidate version' };
export const dynamic = 'force-dynamic';

const RECORDED = !!process.env.KEEL_RECORDED;

export default async function VersionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = getVersion(id);
  if (!v) notFound();
  const prompt = getPrompt(v.prompt_id);
  const base = v.parent_version_id ? getVersion(v.parent_version_id) : null;
  const diff = base ? lineDiff(base.content, v.content) : null;
  const reps = replaysFor(v.id);
  const running = runningExperiment(prompt.id);
  const live = prompt.active_version_id ? getVersion(prompt.active_version_id) : null;
  const tools = enabledTools(v.tools);
  const baseTools = base ? enabledTools(base.tools) : tools;
  const added = tools.filter((t) => !baseTools.includes(t));
  const removed = baseTools.filter((t) => !tools.includes(t));
  const isTool = v.change_type === 'tool' || added.length > 0 || removed.length > 0;
  const src = v.source_finding;

  return (
    <>
      <div className="mb-1 text-[12.5px] text-ink-3">
        <Link href="/prompts" className="hover:text-ink">
          Prompts
        </Link>
      </div>
      <PageHeader
        title={`v${v.version}: ${v.title ?? 'Untitled'}`}
        description={v.hypothesis ? Object.entries(METRICS).reduce((acc, [k, m]) => acc.replaceAll(k, m.toLowerCase()), v.hypothesis) : undefined}
        actions={
          !RECORDED &&
          v.status === 'draft' && (
            <>
              {v.source_conversation_id && (
                <ActionButton url={`/api/prompts/versions/${v.id}/replay`} body={{ conversationId: v.source_conversation_id, samples: 5 }} variant="primary" pendingLabel="Replaying 5 samples… (about 20s)">
                  Replay this case
                </ActionButton>
              )}
              <ActionButton url={`/api/prompts/versions/${v.id}/replay`} pendingLabel="Replaying…">
                Replay on past failures
              </ActionButton>
              {!running && (
                <ActionButton url="/api/experiments" body={{ versionId: v.id, share: 0.5 }} pendingLabel="Starting…" redirectTo="/experiments/:id">
                  Start A/B test
                </ActionButton>
              )}
              {!running && (
                <ActionButton
                  url={`/api/prompts/versions/${v.id}/publish`}
                  variant="danger"
                  confirm={`Confirm: make v${v.version} live for every shopper`}
                >
                  Publish…
                </ActionButton>
              )}
            </>
          )
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2 text-[12.5px]">
        <Tag tone={v.status === 'live' ? 'good' : v.status === 'draft' ? 'brand' : 'neutral'}>{v.status === 'live' ? 'Live' : v.status === 'draft' ? 'Candidate (not live)' : 'Archived'}</Tag>
        <Tag tone={isTool ? 'warn' : 'brand'} title={isTool ? 'Changes what the assistant can do, not only what it is told.' : 'Changes only the instructions.'}>
          {isTool ? 'Tool change' : 'Prompt change'}
        </Tag>
        {v.target_metric && <Tag>Target: {label(METRICS, v.target_metric)}</Tag>}
        <span className="text-ink-3">
          Created {clock(v.created_at)}
          {base ? `, baseline v${base.version}` : ''}
          {live && live.id !== v.id ? `. Live now: v${live.version}` : ''}
        </span>
      </div>

      {v.status === 'draft' && (
        <p className="mb-5 max-w-[90ch] rounded-md border border-line bg-panel px-4 py-3 text-[13px] text-ink-2">
          This candidate is not serving anyone. Customers keep getting {live ? `v${live.version}` : 'the live version'} until someone presses Publish and confirms. Publishing archives the current live
          version; it stays saved and can be restored from its page.
        </p>
      )}
      {v.status === 'archived' && !RECORDED && !running && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-md border border-line bg-panel px-4 py-3 text-[13px] text-ink-2">
          <span>Archived. It is kept so you can roll back.</span>
          <ActionButton url={`/api/prompts/versions/${v.id}/publish`} variant="danger" confirm={`Confirm: restore v${v.version} for every shopper`}>
            Restore this version…
          </ActionButton>
        </div>
      )}

      <div className="space-y-5">
        {src && v.source_conversation_id && (
          <Panel title="Where this came from">
            <p className="text-[13px]">
              Drafted from the finding{' '}
              <Link href={`/conversations/${v.source_conversation_id}#finding-${src.index}`} className="font-medium text-control hover:underline">
                “{src.title}”
              </Link>{' '}
              <Tag tone={src.kind === 'capability_gap' ? 'warn' : 'bad'}>{label(FINDING_KINDS, src.kind)}</Tag>
            </p>
            {isTool ? (
              <p className="mt-2 text-[13px] text-ink-2">
                This is a <strong>tool change</strong>: the assistant lacked the capability, so a prompt edit could not fix it. The tool code already ships in the store; this version turns it on and adds one line on how to use
                it. Tool changes need the same review as code: the tool writes to orders or subscriptions.
              </p>
            ) : (
              <p className="mt-2 text-[13px] text-ink-2">
                This is a <strong>prompt change</strong>: the needed tool was already enabled, and the assistant used it badly or not at all. Only the instructions change.
              </p>
            )}
            {v.changes.length > 0 && (
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[13px] text-ink-2">
                {v.changes.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        {(added.length > 0 || removed.length > 0) && (
          <Panel title={`Tools compared with v${base?.version}`}>
            <ul className="space-y-1.5 text-[13px]">
              {added.map((t) => (
                <li key={t} className="flex flex-wrap items-baseline gap-2">
                  <span className="num font-semibold text-good-ink">+</span>
                  <code className="text-[12.5px] font-medium">{t}</code>
                  <span className="text-ink-2">{toolInfo(t)?.does}</span>
                  {toolInfo(t)?.writes && <Tag tone="warn">Writes data</Tag>}
                </li>
              ))}
              {removed.map((t) => (
                <li key={t} className="flex flex-wrap items-baseline gap-2">
                  <span className="num font-semibold text-critical-ink">−</span>
                  <code className="text-[12.5px] font-medium">{t}</code>
                  <span className="text-ink-2">{toolInfo(t)?.does}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] text-ink-3">Unchanged: {tools.filter((t) => baseTools.includes(t)).join(', ')}</p>
          </Panel>
        )}

        <Panel title={base ? `Prompt changes from v${base.version}` : 'Prompt'} pad={false}>
          <div className="prompt-text max-h-[560px] overflow-auto py-2">
            {diff ? (
              collapse(diff).map((g, i) =>
                g.hidden ? (
                  <details key={i} className="px-4 text-ink-3">
                    <summary className="cursor-pointer text-[12px] select-none">{g.lines.length} unchanged lines</summary>
                    {g.lines.map((l, j) => (
                      <div key={j}>
                        <span className="mr-3 inline-block w-3" />
                        {l.text || ' '}
                      </div>
                    ))}
                  </details>
                ) : (
                  g.lines.map((l, j) => (
                    <div key={`${i}-${j}`} className={`px-4 ${l.op === 'add' ? 'bg-good/10 text-good-ink' : l.op === 'del' ? 'bg-critical/8 text-critical-ink line-through decoration-critical/40' : ''}`}>
                      <span className="mr-3 inline-block w-3 text-ink-3 select-none">{l.op === 'add' ? '+' : l.op === 'del' ? '−' : ''}</span>
                      {l.text || ' '}
                    </div>
                  ))
                ),
              )
            ) : (
              <div className="px-4">{v.content}</div>
            )}
          </div>
        </Panel>

        <section id="replay" className="scroll-mt-6">
          <h2 className="mb-1 text-[15px] font-semibold">Replays</h2>
          <p className="mb-3 max-w-[90ch] text-[12.5px] text-ink-3">
            Offline and dry-run: the store’s real agent code and tools run, but nothing is written (no tickets, refunds or subscription changes) and no customer sees it. Baseline and candidate get the same saved
            messages, customer and page. A replay shows what changed on these cases; it is not an experiment and does not measure an effect on live traffic.
          </p>
          {reps.length === 0 ? (
            <Panel>
              <p className="text-ink-2">
                Not replayed yet.{' '}
                {v.source_conversation_id
                  ? '“Replay this case” runs the conversation this came from 5 times with each version and compares them.'
                  : '“Replay on past failures” regenerates the failing turn of several reviewed conversations with both versions.'}
              </p>
            </Panel>
          ) : (
            reps.map((r) => <ReplayPanel key={r.id} r={r} v={v} base={base} />)
          )}
        </section>
      </div>
    </>
  );
}

function ReplayPanel({ r, v, base }: { r: ReplayRun; v: PromptVersion; base: PromptVersion | null }) {
  const single = !!r.conversation_id;
  const s = r.summary;
  const n = s?.cases ?? r.cases.length;
  const bv = `v${base?.version ?? '?'}`;
  const cv = `v${v.version}`;
  const title = single ? `Same-case replay, ${r.samples ?? n} samples` : `Batch replay, ${n} past failures`;
  return (
    <Panel
      className="mb-4"
      pad={false}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {title}
          <Tag tone="warn" title="Regenerated offline with writes disabled. Not live traffic.">
            Replayed · dry run
          </Tag>
          {r.status === 'running' && <Tag tone="brand">Running</Tag>}
          {r.status === 'failed' && <Tag tone="bad">Failed</Tag>}
        </span>
      }
      action={<span className="text-[12px] text-ink-3">{clock(r.created_at)}</span>}
    >
      {r.status === 'running' && (
        <p role="status" className="flex items-center gap-2 px-4 py-3 text-ink-2">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-ink-3 border-t-transparent" aria-hidden />
          Generating replies and judging them. Refresh in a few seconds.
        </p>
      )}
      {r.status === 'failed' && (
        <div role="alert" className="mx-4 my-3 rounded-md border border-critical/30 bg-critical/5 px-3 py-2 text-[13px] text-critical-ink">
          This replay failed: {r.error ?? 'unknown error'}. Nothing was changed; the live assistant is unaffected. Results below, if any, are partial.
        </div>
      )}
      {s && (
        <div className="border-b border-line-2 px-4 py-3">
          {s.guest && (
            <p className="mb-2 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-[12.5px] text-warn-ink">
              The saved session has no usable customer id, so both versions ran as a signed-out guest. Results on account-specific requests will be off.
            </p>
          )}
          {single ? (
            <table className="w-full max-w-[720px] text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-ink-3">
                  <th className="py-1 pr-4 font-normal">Out of {n} samples</th>
                  <th className="py-1 pr-4 font-normal">Baseline {bv}</th>
                  <th className="py-1 font-normal">Candidate {cv}</th>
                </tr>
              </thead>
              <tbody className="num">
                <Row label="Judge preferred" b={s.baseline} c={s.candidate} n={n} extra={s.tie ? `${s.tie} tie${s.tie === 1 ? '' : 's'}` : undefined} />
                {toolRows(s.baselineTools ?? {}, s.candidateTools ?? {}).map(([name, b, c]) => (
                  <Row key={name} label={`Called ${name}`} b={b} c={c} n={n} mono />
                ))}
                <Row label="Offered something it can’t do" b={s.baselineFalseOffers ?? 0} c={s.candidateFalseOffers ?? 0} n={n} lowerIsBetter />
                <Row label="Claimed an action no tool did" b={s.baselineUnbacked ?? 0} c={s.candidateUnbacked ?? 0} n={n} lowerIsBetter />
              </tbody>
            </table>
          ) : (
            <p className="text-[13px]">
              Judge preferred the candidate in <span className="num font-medium">{s.candidate}</span> of {n}, the baseline in <span className="num font-medium">{s.baseline}</span>
              {s.tie ? `, tie in ${s.tie}` : ''}.
            </p>
          )}
          <p className="mt-2 text-[12px] text-ink-3">
            {single
              ? `${n} samples of one saved case. Counts from the tool log and a pattern check; “judge preferred” is a model’s blind pairwise call. Small sample, one scenario: treat it as a check, not proof.`
              : 'One sample per case, judged blind. Small sample: treat it as a check, not proof.'}
          </p>
        </div>
      )}
      {r.cases.length > 0 && (
        <div className="px-4 pt-3 text-[12.5px] text-ink-2">
          Replayed customer message: <span className="font-medium text-ink">“{r.cases[0].user_message}”</span>
          {r.cases[0].history.length > 1 && ` after ${r.cases[0].history.length - 1} earlier message${r.cases[0].history.length === 2 ? '' : 's'}`}.{' '}
          <Link href={`/conversations/${r.cases[0].conversation_id}`} className="text-control hover:underline">
            Original conversation
          </Link>
        </div>
      )}
      <ul className="divide-y divide-line-2">
        {r.cases.map((c, i) => (
          <SampleRow key={c.id} c={c} single={single} open={i === 0} bv={bv} cv={cv} />
        ))}
      </ul>
    </Panel>
  );
}

type DiffLine = { op: 'same' | 'add' | 'del'; text: string };

/** Folds long runs of unchanged lines so the change is visible without scrolling. */
function collapse(diff: DiffLine[]): Array<{ hidden: boolean; lines: DiffLine[] }> {
  const out: Array<{ hidden: boolean; lines: DiffLine[] }> = [];
  let i = 0;
  while (i < diff.length) {
    if (diff[i].op !== 'same') {
      out.push({ hidden: false, lines: [diff[i++]] });
      continue;
    }
    let j = i;
    while (j < diff.length && diff[j].op === 'same') j++;
    const run = diff.slice(i, j);
    const keepBefore = i === 0 ? 0 : 2;
    const keepAfter = j === diff.length ? 0 : 2;
    if (run.length > keepBefore + keepAfter + 2) {
      if (keepBefore) out.push({ hidden: false, lines: run.slice(0, keepBefore) });
      out.push({ hidden: true, lines: run.slice(keepBefore, run.length - keepAfter) });
      if (keepAfter) out.push({ hidden: false, lines: run.slice(run.length - keepAfter) });
    } else out.push({ hidden: false, lines: run });
    i = j;
  }
  return out;
}

function toolRows(b: Record<string, number>, c: Record<string, number>): Array<[string, number, number]> {
  const names = Array.from(new Set([...Object.keys(b), ...Object.keys(c)])).filter((x) => toolInfo(x)?.writes || x === 'lookup_order');
  return names.sort().map((x) => [x, b[x] ?? 0, c[x] ?? 0]);
}

function Row({ label: l, b, c, n, extra, lowerIsBetter, mono }: { label: string; b: number; c: number; n: number; extra?: string; lowerIsBetter?: boolean; mono?: boolean }) {
  const better = lowerIsBetter ? c < b : false;
  const worse = lowerIsBetter ? c > b : false;
  return (
    <tr className="border-t border-line-2">
      <td className={`py-1.5 pr-4 ${mono ? 'font-mono text-[12px]' : ''}`}>{l}</td>
      <td className="py-1.5 pr-4">
        {b} / {n}
      </td>
      <td className={`py-1.5 ${better ? 'text-good-ink' : worse ? 'text-critical-ink' : ''}`}>
        {c} / {n}
        {extra && <span className="ml-2 text-[12px] text-ink-3">({extra})</span>}
      </td>
    </tr>
  );
}

function ToolChips({ tools }: { tools: ToolRun[] }) {
  if (tools.length === 0) return <span className="text-[12px] text-ink-3">No tool calls</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {tools.map((t, i) => {
        const err = t.result && typeof t.result === 'object' && 'error' in (t.result as object);
        const action = typeof t.args?.action === 'string' ? ` · ${t.args.action}` : '';
        return (
          <span
            key={i}
            title={JSON.stringify(t.args)}
            className={`rounded px-1.5 py-0.5 font-mono text-[11.5px] ${err ? 'bg-critical/10 text-critical-ink' : toolInfo(t.name)?.writes ? 'bg-warn/15 text-warn-ink' : 'bg-line-2 text-ink-2'}`}
          >
            {t.name}
            {action}
            {err ? ' · error' : toolInfo(t.name)?.writes ? ' · dry run' : ''}
          </span>
        );
      })}
    </span>
  );
}

function SampleRow({ c, single, open, bv, cv }: { c: ReplayCase; single: boolean; open: boolean; bv: string; cv: string }) {
  return (
    <li className="px-4 py-3">
      <details open={open}>
        <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-medium">{single ? `Sample ${c.sample ?? ''}` : `“${c.user_message}”`}</span>
          <Tag tone={c.winner === 'candidate' ? 'good' : c.winner === 'baseline' ? 'bad' : 'neutral'}>
            {c.winner === 'candidate' ? 'Judge preferred candidate' : c.winner === 'baseline' ? 'Judge preferred baseline' : 'Tie'}
          </Tag>
        </summary>
        <p className="mt-1 text-[12.5px] text-ink-2">
          <span className="text-ink-3">Judge: </span>
          {c.reason}
        </p>
        <div className="mt-2 grid gap-3 md:grid-cols-2">
          <div>
            <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
              Baseline {bv} <ToolChips tools={c.baseline_tools} />
            </div>
            <div className="rounded-md bg-line-2/70 p-3 text-[13px] whitespace-pre-wrap">{c.baseline_reply}</div>
          </div>
          <div>
            <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
              Candidate {cv} <ToolChips tools={c.candidate_tools} />
            </div>
            <div className="rounded-md border border-line p-3 text-[13px] whitespace-pre-wrap">{c.candidate_reply}</div>
          </div>
        </div>
        {!single && (
          <Link href={`/conversations/${c.conversation_id}`} className="mt-2 inline-block text-[12.5px] text-control hover:underline">
            Original conversation
          </Link>
        )}
      </details>
    </li>
  );
}
