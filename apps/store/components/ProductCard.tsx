import Link from 'next/link';
import { money, type Product } from '@/lib/catalog';
import { ProductArt } from './ProductArt';

export function ProductCard({ p }: { p: Product }) {
  return (
    <Link href={`/products/${p.slug}`} className="group block" data-keel-click={`Product card: ${p.name}`}>
      <div className="relative overflow-hidden rounded-xl">
        <ProductArt art={p.art} accent={p.accent} tile={p.tile} label={p.name} className="aspect-square w-full transition-transform duration-300 group-hover:scale-[1.02]" />
        {p.stock === 'backorder' && <span className="absolute top-3 left-3 rounded-full bg-white px-2.5 py-1 text-[12px] font-medium">Ships {p.shipsBy}</span>}
        {p.stock === 'low' && <span className="absolute top-3 left-3 rounded-full bg-white px-2.5 py-1 text-[12px] font-medium">Few left</span>}
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-3">
        <h3 className="font-display text-[17px] font-semibold leading-snug group-hover:underline">{p.name}</h3>
        <span className="font-display text-[16px] font-medium">{money(p.price)}</span>
      </div>
      <p className="mt-0.5 text-[14px] leading-snug text-muted">{p.tagline}</p>
    </Link>
  );
}
