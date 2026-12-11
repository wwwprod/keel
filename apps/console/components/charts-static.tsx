
export type Fmt = 'int' | 'pct' | 'score';
export const fmtValue = (f: Fmt | undefined, v: number) =>
  f === 'pct' ? `${(v * 100).toFixed(0)}%` : f === 'score' ? String(Math.round(v)) : Number.isInteger(v) ? String(v) : v.toFixed(1);

/** Horizontal bar rows: label, bar, value. Used for rankings and funnels. */
export function Bars({
  rows,
  max,
  color = 'var(--color-control)',
  format: fmtKind,
}: {
  rows: Array<{ label: string; value: number; sub?: string; href?: string; color?: string }>;
  max?: number;
  color?: string;
  format?: Fmt;
}) {
  const format = (v: number) => fmtValue(fmtKind, v);
  const m = max ?? Math.max(1e-9, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const body = (
          <div className="grid grid-cols-[minmax(120px,220px)_1fr_auto] items-center gap-3" title={`${r.label}: ${format(r.value)}`}>
            <span className="truncate text-[13px]">{r.label}</span>
            <span className="relative h-2 rounded-full bg-line-2">
              <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(1.5, (r.value / m) * 100)}%`, background: r.color ?? color }} />
            </span>
            <span className="num w-24 text-right text-[12.5px] text-ink-2">
              {format(r.value)}
              {r.sub && <span className="ml-1 text-ink-3">{r.sub}</span>}
            </span>
          </div>
        );
        return <li key={r.label}>{r.href ? <a href={r.href} className="block rounded hover:bg-line-2/50">{body}</a> : body}</li>;
      })}
    </ul>
  );
}

/** Two values per row on a shared 0–100% axis: with vs without a condition. */
export function DotCompare({ rows, aLabel, bLabel }: { rows: Array<{ label: string; a: number | null; b: number | null; n: string }>; aLabel: string; bLabel: string }) {
  return (
    <div>
      <div className="mb-3 flex gap-4 text-[12px] text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-treatment" /> {aLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-control" /> {bLabel}
        </span>
      </div>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(140px,220px)_1fr_auto] items-center gap-3">
            <span className="text-[13px]">{r.label}</span>
            <span className="relative h-5">
              <span className="absolute top-1/2 h-px w-full bg-line" />
              {[0, 0.5, 1].map((t) => (
                <span key={t} className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-line" style={{ left: `${t * 100}%` }} />
              ))}
              {r.a != null && r.b != null && (
                <span className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-ink-3/40" style={{ left: `${Math.min(r.a, r.b) * 100}%`, width: `${Math.abs(r.a - r.b) * 100}%` }} />
              )}
              {r.b != null && (
                <span title={`${bLabel}: ${(r.b * 100).toFixed(0)}%`} className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-control" style={{ left: `${r.b * 100}%` }} />
              )}
              {r.a != null && (
                <span title={`${aLabel}: ${(r.a * 100).toFixed(0)}%`} className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-treatment" style={{ left: `${r.a * 100}%` }} />
              )}
            </span>
            <span className="num w-28 text-right text-[12px] text-ink-2">
              {r.a == null ? '—' : `${(r.a * 100).toFixed(0)}%`} vs {r.b == null ? '—' : `${(r.b * 100).toFixed(0)}%`}
              <span className="block text-ink-3">{r.n}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-2 grid grid-cols-[minmax(140px,220px)_1fr_auto] gap-3 text-[11px] text-ink-3">
        <span />
        <span className="flex justify-between">
          <span>0%</span>
          <span>50%</span>
          <span>100%</span>
        </span>
        <span className="w-28" />
      </div>
    </div>
  );
}

/** Effect estimate with a 95% interval around zero. */
export function Interval({ diff, lo, hi, scale, unit = 'pts', invert = false }: { diff: number; lo: number; hi: number; scale: number; unit?: string; invert?: boolean }) {
  const toPct = (v: number) => 50 + (v / scale) * 50;
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  const better = invert ? hi < 0 : lo > 0;
  const worse = invert ? lo > 0 : hi < 0;
  const tone = better ? 'var(--color-good)' : worse ? 'var(--color-critical)' : 'var(--color-ink-3)';
  return (
    <div className="relative h-6 w-full min-w-[160px]" title={`${diff.toFixed(1)} ${unit} (95% CI ${lo.toFixed(1)} to ${hi.toFixed(1)})`}>
      <span className="absolute top-1/2 h-px w-full bg-line" />
      <span className="absolute top-0 bottom-0 w-px bg-ink-3" style={{ left: '50%' }} />
      <span className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full" style={{ left: `${clamp(toPct(lo))}%`, width: `${clamp(toPct(hi)) - clamp(toPct(lo))}%`, background: tone, opacity: 0.45 }} />
      <span className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel" style={{ left: `${clamp(toPct(diff))}%`, background: tone }} />
    </div>
  );
}
