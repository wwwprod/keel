import type { Metadata } from 'next';
import { CartView } from '@/components/CartView';
import { currentCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Cart' };

export default async function CartPage() {
  const customer = await currentCustomer();
  return (
    <div className="mx-auto max-w-4xl px-5 pt-10">
      <h1 className="font-display text-[40px] font-bold tracking-tight">Your cart</h1>
      <CartView signedIn={!!customer} shipTo={customer ? `${customer.name}, ${customer.city}` : null} />
    </div>
  );
}
