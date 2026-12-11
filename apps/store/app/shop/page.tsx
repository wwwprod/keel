import Link from 'next/link';
import type { Metadata } from 'next';
import { CATEGORIES, PRODUCTS, type Category } from '@/lib/catalog';
import { ProductCard } from '@/components/ProductCard';

export const metadata: Metadata = { title: 'Shop' };

export default async function Shop({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const { category } = await searchParams;
  const active = category && category in CATEGORIES ? (category as Category) : null;
  const items = active ? PRODUCTS.filter((p) => p.category === active) : PRODUCTS;
  return (
    <div className="mx-auto max-w-6xl px-5 pt-10">
      <h1 className="font-display text-[40px] font-bold tracking-tight">{active ? CATEGORIES[active] : 'All products'}</h1>
      <div className="mt-5 flex flex-wrap gap-2">
        <Link href="/shop" className={`rounded-full border px-4 py-1.5 text-[14px] ${!active ? 'border-ink bg-ink text-white' : 'border-line bg-white hover:border-ink'}`}>
          All
        </Link>
        {Object.entries(CATEGORIES).map(([k, v]) => (
          <Link key={k} href={`/shop?category=${k}`} className={`rounded-full border px-4 py-1.5 text-[14px] ${active === k ? 'border-ink bg-ink text-white' : 'border-line bg-white hover:border-ink'}`}>
            {v}
          </Link>
        ))}
      </div>
      <div className="mt-8 grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
        {items.map((p) => (
          <ProductCard key={p.slug} p={p} />
        ))}
      </div>
    </div>
  );
}
