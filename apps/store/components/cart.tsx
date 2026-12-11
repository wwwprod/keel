'use client';

import Link from 'next/link';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { track } from '@/lib/analytics';

export interface CartLine {
  sku: string;
  name: string;
  price: number;
  qty: number;
  slug: string;
}

interface CartApi {
  lines: CartLine[];
  add: (line: Omit<CartLine, 'qty'>, source?: string) => void;
  setQty: (sku: string, qty: number) => void;
  clear: () => void;
  count: number;
  subtotal: number;
}

const Ctx = createContext<CartApi | null>(null);
const KEY = 'alder_cart';

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  useEffect(() => {
    try {
      setLines(JSON.parse(localStorage.getItem(KEY) || '[]'));
    } catch {
      setLines([]);
    }
  }, []);
  const save = (next: CartLine[]) => {
    setLines(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {}
  };
  const api: CartApi = {
    lines,
    add: (line, source = 'product_page') => {
      const existing = lines.find((l) => l.sku === line.sku);
      save(existing ? lines.map((l) => (l.sku === line.sku ? { ...l, qty: l.qty + 1 } : l)) : [...lines, { ...line, qty: 1 }]);
      track('cart.add', { sku: line.sku, name: line.name, price: line.price, source });
    },
    setQty: (sku, qty) => save(qty <= 0 ? lines.filter((l) => l.sku !== sku) : lines.map((l) => (l.sku === sku ? { ...l, qty } : l))),
    clear: () => save([]),
    count: lines.reduce((a, l) => a + l.qty, 0),
    subtotal: lines.reduce((a, l) => a + l.qty * l.price, 0),
  };
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useCart() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCart outside CartProvider');
  return c;
}

export function CartLink() {
  const { count } = useCart();
  return (
    <Link href="/cart" className="relative rounded-full px-3 py-1.5 hover:bg-black/5" aria-label={`Cart, ${count} items`}>
      Cart
      {count > 0 && <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-alder px-1.5 text-[11px] font-semibold text-white">{count}</span>}
    </Link>
  );
}

export function AddToCart({ sku, name, price, slug, disabled, label = 'Add to cart' }: { sku: string; name: string; price: number; slug: string; disabled?: boolean; label?: string }) {
  const { add } = useCart();
  const [added, setAdded] = useState(false);
  return (
    <button
      disabled={disabled}
      data-keel-click={`Add to cart: ${name}`}
      onClick={() => {
        add({ sku, name, price, slug });
        setAdded(true);
        setTimeout(() => setAdded(false), 1800);
      }}
      className="w-full rounded-full bg-alder px-6 py-3 text-[15px] font-semibold text-white hover:bg-alder-dark disabled:opacity-50 sm:w-auto"
    >
      {added ? 'Added to cart' : label}
    </button>
  );
}
