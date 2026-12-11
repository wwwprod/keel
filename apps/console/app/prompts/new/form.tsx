'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function NewVersionForm({ initial }: { initial: string }) {
  const router = useRouter();
  const [content, setContent] = useState(initial);
  const [title, setTitle] = useState('');
  const [hypothesis, setHypothesis] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="max-w-4xl space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const res = await fetch('/api/prompts/versions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, title, hypothesis }) });
        const body = (await res.json()) as { id?: string; error?: string };
        if (!res.ok || !body.id) {
          setError(body.error ?? 'Could not save the version.');
          setBusy(false);
          return;
        }
        router.push(`/prompts/${body.id}`);
      }}
    >
      <label className="block">
        <span className="text-[13px] font-medium">Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80} placeholder="Confirm return eligibility before starting a return" className="mt-1 w-full rounded-md border border-line bg-panel px-3 py-2 outline-none focus:border-control" />
      </label>
      <label className="block">
        <span className="text-[13px] font-medium">Hypothesis</span>
        <input value={hypothesis} onChange={(e) => setHypothesis(e.target.value)} placeholder="If the assistant checks condition first, fewer returns are approved by mistake." className="mt-1 w-full rounded-md border border-line bg-panel px-3 py-2 outline-none focus:border-control" />
      </label>
      <label className="block">
        <span className="text-[13px] font-medium">Prompt</span>
        <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={22} className="prompt-text mt-1 w-full rounded-md border border-line bg-panel px-3 py-2 outline-none focus:border-control" />
      </label>
      {error && <p role="alert" className="text-[13px] text-critical-ink">{error}</p>}
      <button disabled={busy} className="rounded-md bg-brand px-4 py-2 text-[13px] font-medium text-white disabled:opacity-60">
        {busy ? 'Saving…' : 'Save as candidate'}
      </button>
    </form>
  );
}
