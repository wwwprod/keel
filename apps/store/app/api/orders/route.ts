import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { productBySku } from '@/lib/catalog';
import { createOrder } from '@/lib/db';
import { currentCustomer } from '@/lib/session';

export const dynamic = 'force-dynamic';

const Body = z.object({
  items: z.array(z.object({ sku: z.string(), qty: z.number().int().min(1).max(10) })).min(1),
  method: z.enum(['standard', 'express']),
});

export async function POST(req: NextRequest) {
  const customer = await currentCustomer();
  if (!customer) return NextResponse.json({ error: 'Sign in to place an order.' }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Your cart is empty.' }, { status: 400 });
  const items = parsed.data.items.flatMap((i) => {
    const p = productBySku(i.sku);
    return p ? [{ sku: p.sku, name: p.name, qty: i.qty, price: p.price }] : [];
  });
  const order = createOrder(customer.id, items, parsed.data.method);
  return NextResponse.json({ id: order.id, total: order.total });
}
