import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { money, productBySku } from '@/lib/catalog';
import { orderById, returnsFor } from '@/lib/db';
import { currentCustomer } from '@/lib/session';
import { ProductArt } from '@/components/ProductArt';
import { StatusPill } from '@/components/StatusPill';
import { OpenChatButton } from '@/components/SupportChat';

export const dynamic = 'force-dynamic';

const d = (ts: number | null) => (ts ? new Date(ts).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '—');

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ placed?: string }> }) {
  const c = await currentCustomer();
  const { id } = await params;
  if (!c) redirect(`/sign-in?next=/account/orders/${id}`);
  const o = orderById(id);
  if (!o || o.customer_id !== c.id) notFound();
  const placed = (await searchParams).placed === '1';
  const returns = returnsFor(o.id);
  return (
    <div className="mx-auto max-w-4xl px-5 pt-10">
      <Link href="/account" className="text-[14px] text-muted hover:text-ink">Your orders</Link>
      {placed && <div className="mt-4 rounded-xl bg-[#E3EFE7] px-4 py-3 text-[15px] text-[#1F5A3A]">Order placed. A confirmation is on its way to {c.email}.</div>}
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <h1 className="font-display text-[36px] font-bold tracking-tight">Order #{o.id}</h1>
        <StatusPill status={o.status} />
      </div>
      <div className="mt-6 grid gap-4 text-[14.5px] sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-white p-4"><div className="text-muted">Placed</div><div className="mt-1 font-medium">{d(o.placed_at)}</div></div>
        <div className="rounded-xl border border-line bg-white p-4">
          <div className="text-muted">{o.status === 'delivered' ? 'Delivered' : 'Estimated delivery'}</div>
          <div className="mt-1 font-medium">{o.status === 'delivered' ? d(o.delivered_at) : d(o.eta)}</div>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <div className="text-muted">Tracking</div>
          <div className="mt-1 font-medium">{o.tracking ? `${o.carrier} ${o.tracking}` : 'Available when it ships'}</div>
        </div>
      </div>
      <ul className="mt-6 divide-y divide-line rounded-2xl border border-line bg-white">
        {o.items.map((i) => {
          const p = productBySku(i.sku);
          return (
            <li key={i.sku} className="flex items-center gap-4 px-5 py-4">
              {p && <ProductArt art={p.art} accent={p.accent} tile={p.tile} label={p.name} className="h-16 w-16 rounded-lg" />}
              <div className="flex-1">
                {p ? <Link href={`/products/${p.slug}`} className="font-medium hover:underline">{i.name}</Link> : i.name}
                <div className="text-[13.5px] text-muted">Qty {i.qty}</div>
              </div>
              <span>{money(i.price * i.qty)}</span>
            </li>
          );
        })}
        <li className="flex justify-between px-5 py-4 font-semibold"><span>Total</span><span>{money(o.total)}</span></li>
      </ul>
      {returns.length > 0 && <p className="mt-4 text-[14.5px]">Return {returns.map((r) => r.id).join(', ')} is open. We emailed a prepaid label.</p>}
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <OpenChatButton prefill={`About order #${o.id}: `}>Get help with this order</OpenChatButton>
        <span className="text-[14px] text-muted">Returns are open for 30 days after delivery.</span>
      </div>
    </div>
  );
}
