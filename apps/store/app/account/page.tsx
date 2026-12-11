import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { money, productBySku } from '@/lib/catalog';
import { ordersFor, subscriptionsFor } from '@/lib/db';
import { currentCustomer } from '@/lib/session';
import { StatusPill } from '@/components/StatusPill';
import { SignOut } from '@/components/SignOut';

export const metadata: Metadata = { title: 'Your account' };
export const dynamic = 'force-dynamic';

export default async function Account() {
  const c = await currentCustomer();
  if (!c) redirect('/sign-in?next=/account');
  const orders = ordersFor(c.id);
  const subs = subscriptionsFor(c.id);
  return (
    <div className="mx-auto max-w-4xl px-5 pt-10">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[40px] font-bold tracking-tight">Hi, {c.name.split(' ')[0]}</h1>
          <p className="text-muted">{c.email}</p>
        </div>
        <SignOut />
      </div>
      <h2 className="mt-10 font-display text-[22px] font-bold">Orders</h2>
      <ul className="mt-3 divide-y divide-line rounded-2xl border border-line bg-white">
        {orders.map((o) => (
          <li key={o.id}>
            <Link href={`/account/orders/${o.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-4 hover:bg-stone/60">
              <span className="w-24 font-medium">#{o.id}</span>
              <span className="flex-1 text-[14.5px] text-muted">{o.items.map((i) => i.name).join(', ')}</span>
              <StatusPill status={o.status} />
              <span className="w-20 text-right">{money(o.total)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {subs.length > 0 && (
        <>
          <h2 className="mt-10 font-display text-[22px] font-bold">Subscriptions</h2>
          <ul className="mt-3 divide-y divide-line rounded-2xl border border-line bg-white">
            {subs.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-6 px-5 py-4 text-[14.5px]">
                <span className="flex-1 font-medium">{productBySku(s.sku)?.name}, every {s.every_days} days</span>
                <span className="text-muted">{s.status === 'paused' ? 'Paused' : `Next roast ${new Date(s.next_roast).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
