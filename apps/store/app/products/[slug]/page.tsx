import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { CATEGORIES, PRODUCTS, money, productBySlug } from '@/lib/catalog';
import { ProductArt } from '@/components/ProductArt';
import { AddToCart } from '@/components/cart';
import { ProductCard } from '@/components/ProductCard';
import { OpenChatButton } from '@/components/SupportChat';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = productBySlug((await params).slug);
  return { title: p?.name ?? 'Product' };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = productBySlug((await params).slug);
  if (!p) notFound();
  const related = PRODUCTS.filter((x) => x.category === p.category && x.slug !== p.slug).slice(0, 4);
  return (
    <div className="mx-auto max-w-6xl px-5 pt-8">
      <nav className="text-[13.5px] text-muted" aria-label="Breadcrumb">
        <Link href="/shop" className="hover:text-ink">Shop</Link> / <Link href={`/shop?category=${p.category}`} className="hover:text-ink">{CATEGORIES[p.category]}</Link>
      </nav>
      <div className="mt-5 grid gap-10 md:grid-cols-2">
        <div className="overflow-hidden rounded-2xl">
          <ProductArt art={p.art} accent={p.accent} tile={p.tile} label={p.name} className="aspect-square w-full" />
        </div>
        <div>
          <h1 className="font-display text-[38px] leading-tight font-bold tracking-tight">{p.name}</h1>
          <p className="mt-2 font-display text-[24px] font-medium">{money(p.price)}</p>
          <p className="mt-4 text-[16.5px] leading-relaxed text-muted">{p.description}</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <AddToCart sku={p.sku} name={p.name} price={p.price} slug={p.slug} label={p.stock === 'backorder' ? `Pre-order, ships ${p.shipsBy}` : 'Add to cart'} />
            <OpenChatButton prefill={`Question about the ${p.name}: `}>Ask a question</OpenChatButton>
          </div>
          <p className="mt-3 text-[13.5px] text-muted">
            {p.stock === 'backorder' ? `Back in stock ${p.shipsBy}. Pre-orders ship first.` : p.stock === 'low' ? 'Only a few left. Ships tomorrow.' : 'In stock. Ships tomorrow from Portland.'}
          </p>
          <dl className="mt-8 divide-y divide-line border-y border-line text-[14.5px]">
            {p.specs.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[140px_1fr] gap-4 py-2.5">
                <dt className="text-muted">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {p.compatibility && <p className="mt-4 text-[14.5px]"><span className="font-medium">Works with:</span> {p.compatibility}</p>}
        </div>
      </div>
      {related.length > 0 && (
        <section className="mt-20">
          <h2 className="font-display text-[24px] font-bold">More {CATEGORIES[p.category].toLowerCase()}</h2>
          <div className="mt-6 grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-4">
            {related.map((r) => (
              <ProductCard key={r.slug} p={r} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
