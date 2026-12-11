import Link from 'next/link';
import { CATEGORIES, PRODUCTS, productBySlug } from '@/lib/catalog';
import { ProductArt } from '@/components/ProductArt';
import { ProductCard } from '@/components/ProductCard';

export default function Home() {
  const hero = productBySlug('burr-grinder-s1')!;
  const kettle = productBySlug('electric-gooseneck-kettle')!;
  const best = PRODUCTS.filter((p) => p.bestseller).concat(PRODUCTS.filter((p) => ['burr-grinder-pro', 'ceramic-cone-dripper', 'precision-scale', 'ethiopia-guji', 'french-press'].includes(p.slug)));
  return (
    <>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pt-12 pb-16 md:grid-cols-[1.1fr_1fr] md:pt-16">
        <div>
          <h1 className="font-display text-[44px] leading-[1.02] font-bold tracking-[-0.02em] sm:text-[60px]">
            Grind it fresh.
            <br />
            Pour it slow.
          </h1>
          <p className="mt-5 max-w-[46ch] text-[17px] leading-relaxed text-muted">
            Grinders, kettles and brewers we use every morning, plus coffee roasted to order twice a week. Two-year warranty on every machine.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href={`/products/${hero.slug}`} className="rounded-full bg-alder px-6 py-3 text-[15px] font-semibold text-white hover:bg-alder-dark">
              Shop the Burr Grinder S1
            </Link>
            <Link href="/shop" className="rounded-full border border-ink px-6 py-3 text-[15px] font-medium hover:bg-ink hover:text-white">
              Browse everything
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-5 gap-3">
          <Link href={`/products/${hero.slug}`} className="col-span-3 overflow-hidden rounded-2xl">
            <ProductArt art={hero.art} accent={hero.accent} tile={hero.tile} label={hero.name} className="h-full w-full" />
          </Link>
          <Link href={`/products/${kettle.slug}`} className="col-span-2 self-end overflow-hidden rounded-2xl">
            <ProductArt art={kettle.art} accent={kettle.accent} tile={kettle.tile} label={kettle.name} className="aspect-[4/5] w-full" />
          </Link>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5">
        <div className="flex flex-wrap gap-2">
          {Object.entries(CATEGORIES).map(([k, v]) => (
            <Link key={k} href={`/shop?category=${k}`} className="rounded-full border border-line bg-white px-4 py-2 text-[14.5px] hover:border-ink">
              {v}
            </Link>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-12 max-w-6xl px-5">
        <h2 className="font-display text-[28px] font-bold tracking-tight">What people are brewing with</h2>
        <div className="mt-6 grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-4">
          {best.slice(0, 8).map((p) => (
            <ProductCard key={p.slug} p={p} />
          ))}
        </div>
      </section>

      <section className="mx-auto mt-20 grid max-w-6xl gap-6 px-5 md:grid-cols-3">
        {[
          ['Free shipping over $60', 'Orders leave Portland within one business day. Express 2-day is $14.'],
          ['30-day returns', 'Send back unused gear within 30 days of delivery. Defective returns ship free.'],
          ['Two-year warranty', 'Grinders, kettles and espresso machines are covered against defects.'],
        ].map(([t, d]) => (
          <div key={t} className="border-t-2 border-ink pt-4">
            <h3 className="font-display text-[19px] font-semibold">{t}</h3>
            <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{d}</p>
          </div>
        ))}
      </section>
    </>
  );
}
