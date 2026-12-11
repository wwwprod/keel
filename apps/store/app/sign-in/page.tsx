import type { Metadata } from 'next';
import { SignInForm } from '@/components/SignInForm';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <div className="mx-auto max-w-md px-5 pt-14">
      <h1 className="font-display text-[36px] font-bold tracking-tight">Sign in</h1>
      <p className="mt-1 text-muted">Track orders, start returns and manage subscriptions.</p>
      <SignInForm next={next && next.startsWith('/') ? next : '/account'} />
    </div>
  );
}
