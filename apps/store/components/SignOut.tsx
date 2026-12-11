'use client';

import { useRouter } from 'next/navigation';

export function SignOut() {
  const router = useRouter();
  return (
    <button
      onClick={async () => {
        await fetch('/api/account/sign-out', { method: 'POST' });
        router.push('/');
        router.refresh();
      }}
      className="rounded-full border border-line px-4 py-2 text-[14px] hover:border-ink"
    >
      Sign out
    </button>
  );
}
