'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';

const NAV = [
  { href: '/', label: 'Overview' },
  { href: '/conversations', label: 'Conversations' },
  { href: '/behavior', label: 'Behavior' },
  { href: '/insights', label: 'Insights' },
  { href: '/prompts', label: 'Prompts' },
  { href: '/experiments', label: 'Experiments' },
  { href: '/install', label: 'Install' },
];

export function Nav() {
  const path = usePathname();
  const sp = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of ['range', 'traffic']) {
    const v = sp.get(k);
    if (v) keep.set(k, v);
  }
  const qs = keep.toString() ? `?${keep}` : '';
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {NAV.map((n) => {
        const active = n.href === '/' ? path === '/' : path.startsWith(n.href);
        return (
          <Link
            key={n.href}
            href={n.href + (n.href === '/install' ? '' : qs)}
            aria-current={active ? 'page' : undefined}
            className={`rounded-md px-3 py-1.5 text-[13.5px] ${active ? 'bg-brand text-white' : 'text-ink-2 hover:bg-line-2 hover:text-ink'}`}
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

function Segmented({ name, options, value }: { name: string; options: Array<[string, string]>; value: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  return (
    <div role="radiogroup" aria-label={name} className="inline-flex rounded-md border border-line bg-panel p-0.5">
      {options.map(([v, l]) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          onClick={() => {
            const next = new URLSearchParams(sp.toString());
            next.set(name, v);
            router.push(`${path}?${next}`);
          }}
          className={`rounded px-2.5 py-1 text-[12.5px] ${value === v ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink'}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function Filters() {
  const sp = useSearchParams();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented
        name="traffic"
        value={sp.get('traffic') ?? 'all'}
        options={[
          ['all', 'All traffic'],
          ['live', 'Live'],
          ['simulated', 'Simulated'],
          ['seeded', 'Seeded'],
          ['recorded', 'Recorded'],
        ]}
      />
      <Segmented
        name="range"
        value={sp.get('range') ?? '7d'}
        options={[
          ['24h', '24h'],
          ['7d', '7d'],
          ['30d', '30d'],
          ['all', 'All'],
        ]}
      />
    </div>
  );
}

/** POSTs JSON to an API route, then refreshes server components. */
export function ActionButton({
  url,
  body,
  children,
  variant = 'secondary',
  pendingLabel,
  redirectTo,
  confirm,
}: {
  url: string;
  body?: unknown;
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'danger';
  pendingLabel?: string;
  /** Path to open on success; `:id` is replaced with the response's id. */
  redirectTo?: string;
  confirm?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const styles = {
    primary: 'bg-brand text-white hover:bg-[#173d4a] border-brand',
    secondary: 'bg-panel text-ink border-line hover:bg-line-2',
    danger: 'bg-panel text-critical-ink border-line hover:bg-critical/5',
  } as const;
  const loading = busy || pending;
  return (
    <span data-action className="inline-flex flex-col items-end gap-1">
      <button
        disabled={loading}
        onClick={async () => {
          if (confirm && !armed) {
            setArmed(true);
            return;
          }
          setArmed(false);
          setError(null);
          setBusy(true);
          try {
            const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
            const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
            if (!res.ok) throw new Error(String(json.error ?? `Request failed (${res.status})`));
            const to = redirectTo ? redirectTo.replace(':id', String(json.id ?? '')) : null;
            start(() => {
              if (to) router.push(to);
              else router.refresh();
            });
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
        className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-[13px] font-medium disabled:opacity-60 ${styles[variant]}`}
      >
        {loading && <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
        {loading ? pendingLabel ?? children : armed ? confirm : children}
      </button>
      {error && <span role="alert" className="max-w-[40ch] text-right text-[12px] text-critical-ink">{error}</span>}
    </span>
  );
}

export function Expand({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
        <span className={`text-ink-3 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden>
          ▸
        </span>
        {summary}
      </button>
      {open && <div className="mt-3 pl-5">{children}</div>}
    </div>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="rounded border border-line bg-panel px-2 py-1 text-[12px] text-ink-2 hover:text-ink"
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}
