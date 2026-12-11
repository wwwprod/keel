'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function SignInForm({ next }: { next: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-8 space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setError(null);
        const res = await fetch('/api/account/sign-in', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: f.get('email'), password: f.get('password') }),
        });
        const body = (await res.json()) as { error?: string };
        if (!res.ok) {
          setError(body.error ?? 'Sign-in failed.');
          setBusy(false);
          return;
        }
        router.push(next);
        router.refresh();
      }}
    >
      <label className="block">
        <span className="text-[14px] font-medium">Email</span>
        <input name="email" type="email" required autoComplete="email" className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2.5 outline-none focus:border-alder" />
      </label>
      <label className="block">
        <span className="text-[14px] font-medium">Password</span>
        <input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2.5 outline-none focus:border-alder" />
      </label>
      {error && <p role="alert" className="text-[14px] text-[#8C2F1C]">{error}</p>}
      <button disabled={busy} className="w-full rounded-full bg-alder py-3 font-semibold text-white hover:bg-alder-dark disabled:opacity-60">
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
