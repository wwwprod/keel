import Link from 'next/link';
import type { ReactNode } from 'react';
import { OUTCOMES, label } from '@/lib/taxonomy';

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-[70ch] text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, action, children, className = '', pad = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`rounded-lg border border-line bg-panel ${className}`}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-line-2 px-4 py-3">
          <h2 className="text-[13px] font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className={pad ? 'p-4' : ''}>{children}</div>
    </section>
  );
}

export function Stat({ label: l, value, sub, href }: { label: string; value: ReactNode; sub?: ReactNode; href?: string }) {
  const body = (
    <>
      <div className="text-[12px] text-ink-2">{l}</div>
      <div className="num mt-1 text-[24px] font-semibold leading-tight tracking-tight">{value}</div>
      {sub && <div className="num mt-1 text-[12px] text-ink-3">{sub}</div>}
    </>
  );
  return href ? (
    <Link href={href} className="block px-4 py-3 hover:bg-line-2/60">
      {body}
    </Link>
  ) : (
    <div className="px-4 py-3">{body}</div>
  );
}

const OUTCOME_STYLE: Record<string, { cls: string; icon: string }> = {
  resolved: { cls: 'text-good-ink bg-good/10', icon: '✓' },
  partially_resolved: { cls: 'text-warn-ink bg-warn/15', icon: '◐' },
  unresolved: { cls: 'text-critical-ink bg-critical/10', icon: '✕' },
  escalated: { cls: 'text-serious-ink bg-serious/15', icon: '↗' },
  abandoned: { cls: 'text-critical-ink bg-critical/10', icon: '⤺' },
};

export function OutcomeBadge({ outcome }: { outcome: string | null | undefined }) {
  if (!outcome) return <span className="text-[12px] text-ink-3">Not analyzed</span>;
  const s = OUTCOME_STYLE[outcome] ?? { cls: 'bg-line-2 text-ink-2', icon: '•' };
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-medium whitespace-nowrap ${s.cls}`}>
      <span aria-hidden>{s.icon}</span>
      {label(OUTCOMES, outcome)}
    </span>
  );
}

export function Tag({ children, tone = 'neutral', title }: { children: ReactNode; tone?: 'neutral' | 'control' | 'treatment' | 'brand' | 'warn' | 'bad' | 'good'; title?: string }) {
  const tones = {
    neutral: 'bg-line-2 text-ink-2',
    control: 'bg-control/10 text-[#1c5cab]',
    treatment: 'bg-treatment/12 text-[#a8431b]',
    brand: 'bg-brand-soft text-brand',
    warn: 'bg-warn/15 text-warn-ink',
    bad: 'bg-critical/10 text-critical-ink',
    good: 'bg-good/10 text-good-ink',
  } as const;
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function VariantTag({ variant, version }: { variant: string | null; version: number | null }) {
  if (variant === 'control') return <Tag tone="control">Control{version ? ` v${version}` : ''}</Tag>;
  if (variant === 'treatment') return <Tag tone="treatment">Treatment{version ? ` v${version}` : ''}</Tag>;
  return <Tag>{version ? `v${version}` : 'Fallback'}</Tag>;
}

export function Score({ value, max = 5 }: { value: number | null | undefined; max?: number }) {
  if (value == null) return <span className="text-ink-3">—</span>;
  return (
    <span className="num inline-flex items-center gap-1.5">
      <span className="inline-flex gap-[2px]" aria-hidden>
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className={`h-2.5 w-1.5 rounded-[1px] ${i < Math.round(value) ? 'bg-ink-2' : 'bg-line'}`} />
        ))}
      </span>
      <span className="text-[12px] text-ink-2">{value.toFixed(value % 1 ? 1 : 0)}</span>
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line bg-panel px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-[56ch] text-ink-2">{children}</div>}
    </div>
  );
}

export const pct = (v: number | null | undefined, digits = 0) => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`);
export const usd = (v: number | null | undefined) =>
  v == null ? '—' : v < 0.01 ? `$${v.toFixed(4)}` : v < 1 ? `$${v.toFixed(3)}` : `$${v.toFixed(2)}`;
export const ms = (v: number | null | undefined) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`);
export const dur = (v: number) => {
  const s = Math.round(v / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
};

export function ago(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function clock(ts: number): string {
  return new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function Delta({ value, digits = 0, unit = 'pts', invert = false }: { value: number | null | undefined; digits?: number; unit?: string; invert?: boolean }) {
  if (value == null || !Number.isFinite(value)) return <span className="text-ink-3">—</span>;
  const good = invert ? value < 0 : value > 0;
  const zero = Math.abs(value) < 1e-9;
  return (
    <span className={`num ${zero ? 'text-ink-3' : good ? 'text-good-ink' : 'text-critical-ink'}`}>
      {value > 0 ? '+' : value < 0 ? '−' : ''}
      {Math.abs(value).toFixed(digits)}
      {unit ? ` ${unit}` : ''}
    </span>
  );
}

const TRAFFIC_HELP: Record<string, string> = {
  live: 'A real visitor on the storefront, with live model calls.',
  simulated: 'A model-driven shopper in headless Chrome. Real model and tool calls; not a real customer.',
  seeded: 'Created by the demo seed script from a saved transcript. Not a live visitor.',
  recorded: 'Recorded earlier and shown read-only. Nothing here is happening now.',
};

export function TrafficTag({ traffic }: { traffic: string | null | undefined }) {
  const t = traffic ?? 'live';
  const label = t === 'live' ? 'Live' : t === 'simulated' ? 'Simulated' : t === 'seeded' ? 'Seeded' : t === 'recorded' ? 'Recorded' : t;
  if (process.env.KEEL_RECORDED) {
    // Recorded mode replays a snapshot: nothing is live, whatever it was when captured.
    return (
      <Tag tone="warn" title={`Recorded ${process.env.KEEL_RECORDED_AT ?? 'earlier'}. ${TRAFFIC_HELP[t] ?? ''} Shown read-only; nothing here is happening now.`}>
        Recorded{t !== 'recorded' ? ` · was ${label.toLowerCase()}` : ''}
      </Tag>
    );
  }
  const tone = t === 'live' ? 'good' : t === 'recorded' ? 'warn' : 'neutral';
  return (
    <Tag tone={tone} title={TRAFFIC_HELP[t]}>
      {t === 'live' && <span className="h-1.5 w-1.5 rounded-full bg-good" aria-hidden />}
      {label}
    </Tag>
  );
}

export function LevelTag({ level, value }: { level: 'high' | 'medium' | 'low'; value?: number }) {
  const tone = level === 'high' ? 'good' : level === 'medium' ? 'warn' : 'bad';
  return (
    <Tag tone={tone}>
      {level === 'high' ? 'High' : level === 'medium' ? 'Medium' : 'Low'} confidence{value != null ? ` (${Math.round(value * 100)}%)` : ''}
    </Tag>
  );
}
