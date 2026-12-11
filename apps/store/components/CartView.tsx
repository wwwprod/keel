'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { money, productBySku } from '@/lib/catalog';
import { track } from '@/lib/analytics';
import { useCart } from './cart';
import { ProductArt } from './ProductArt';

export function CartView({ signedIn, shipTo }: { signedIn: boolean; shipTo: string | null }) {
  const { lines, setQty, subtotal, clear } = useCart();
  const router = useRouter();
  const [method, setMethod] = useState<'standard' | 'express'>('standard');
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shipping = method === 'express' ? 14 : subtotal >= 60 || subtotal === 0 ? 0 : 6.95;

  if (lines.length === 0) {
    return (
      <div className="mt-8 rounded-2xl border border-line bg-white p-10 text-center">
        <p className="text-[17px]">Your cart is empty.</p>
        <Link href="/shop" className="mt-4 inline-block rounded-full bg-alder px-6 py-3 font-semibold text-white">
          Browse products
        </Link>
      </div>
    );
  }

  async function placeOrder() {
    setPlacing(true);
    setError(null);
    track('checkout.start', { items: lines.length, subtotal, method });
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items: lines.map((l) => ({ sku: l.sku, qty: l.qty })), method }),
      });
      const body = (await res.json()) as { id?: string; total?: number; error?: string };
      if (!res.ok || !body.id) throw new Error(body.error || 'We couldn’t place the order. Try again.');
      track('order.placed', { orderId: body.id, total: body.total, items: lines.map((l) => l.sku) });
      clear();
      router.push(`/account/orders/${body.id}?placed=1`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPlacing(false);
    }
  }

  return (
    <div className="mt-8 grid gap-8 md:grid-cols-[1fr_320px]">
      <ul className="divide-y divide-line border-y border-line">
        {lines.map((l) => {
          const p = productBySku(l.sku);
          return (
            <li key={l.sku} className="flex items-center gap-4 py-4">
              {p && <ProductArt art={p.art} accent={p.accent} tile={p.tile} label={p.name} className="h-20 w-20 rounded-lg" />}
              <div className="flex-1">
                <Link href={`/products/${l.slug}`} className="font-display text-[17px] font-semibold hover:underline">{l.name}</Link>
                <p className="text-[14px] text-muted">{money(l.price)}</p>
              </div>
              <div className="flex items-center rounded-full border border-line">
                <button className="px-3 py-1" onClick={() => setQty(l.sku, l.qty - 1)} aria-label={`Remove one ${l.name}`}>−</button>
                <span className="w-6 text-center">{l.qty}</span>
                <button className="px-3 py-1" onClick={() => setQty(l.sku, l.qty + 1)} aria-label={`Add one ${l.name}`}>+</button>
              </div>
            </li>
          );
        })}
      </ul>
      <aside className="h-fit rounded-2xl border border-line bg-white p-5">
        <fieldset className="space-y-2 text-[14.5px]">
          <legend className="mb-2 font-medium">Delivery</legend>
          {(['standard', 'express'] as const).map((m) => (
            <label key={m} className="flex cursor-pointer items-center justify-between rounded-lg border border-line px-3 py-2 has-[:checked]:border-alder">
              <span className="flex items-center gap-2">
                <input type="radio" name="method" checked={method === m} onChange={() => setMethod(m)} />
                {m === 'standard' ? 'Standard, 3–5 days' : 'Express, 2 days'}
              </span>
              <span>{m === 'express' ? '$14' : subtotal >= 60 ? 'Free' : '$6.95'}</span>
            </label>
          ))}
        </fieldset>
        <dl className="mt-5 space-y-1.5 text-[14.5px]">
          <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{money(subtotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Shipping</dt><dd>{shipping === 0 ? 'Free' : money(shipping)}</dd></div>
          <div className="flex justify-between border-t border-line pt-2 text-[16px] font-semibold"><dt>Total</dt><dd>{money(subtotal + shipping)}</dd></div>
        </dl>
        {signedIn ? (
          <>
            <p className="mt-4 text-[13.5px] text-muted">Ships to {shipTo}. Charged to the card on file.</p>
            <button onClick={placeOrder} disabled={placing} className="mt-3 w-full rounded-full bg-alder py-3 font-semibold text-white hover:bg-alder-dark disabled:opacity-60">
              {placing ? 'Placing order…' : 'Place order'}
            </button>
          </>
        ) : (
          <Link href="/sign-in?next=/cart" className="mt-4 block rounded-full bg-alder py-3 text-center font-semibold text-white">Sign in to check out</Link>
        )}
        {error && <p role="alert" className="mt-3 text-[13.5px] text-[#8C2F1C]">{error}</p>}
      </aside>
    </div>
  );
}
