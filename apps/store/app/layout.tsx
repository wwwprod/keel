import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';
import { CartLink, CartProvider } from '@/components/cart';
import { SupportChat } from '@/components/SupportChat';
import { Identify } from '@/components/Identify';
import { currentCustomer } from '@/lib/session';

export const metadata: Metadata = {
  title: { default: 'Alder Coffee Supply', template: '%s | Alder Coffee Supply' },
  description: 'Grinders, kettles, brewers and fresh coffee for brewing at home. Free shipping over $60.',
};

const KEEL_HOST = process.env.NEXT_PUBLIC_KEEL_HOST || 'http://localhost:4100';
const KEEL_PUBLIC_KEY = process.env.NEXT_PUBLIC_KEEL_PUBLIC_KEY || 'pk_alder_live_7c1d0e9a';

const NAV = [
  ['/shop?category=grinders', 'Grinders'],
  ['/shop?category=kettles', 'Kettles'],
  ['/shop?category=brewers', 'Brewers'],
  ['/shop?category=espresso', 'Espresso'],
  ['/shop?category=coffee', 'Coffee'],
] as const;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const customer = await currentCustomer();
  return (
    <html lang="en">
      <head>
        {/* Keel: session, behavior and chat analytics */}
        <script src={`${KEEL_HOST}/sdk/keel.js`} data-key={KEEL_PUBLIC_KEY} data-host={KEEL_HOST} defer />
      </head>
      <body>
        <CartProvider>
          <div className="bg-alder px-4 py-2 text-center text-[13px] text-white">Free shipping on orders over $60. Ships in 1 business day from Portland.</div>
          <header className="sticky top-0 z-30 border-b border-line bg-ground/95 backdrop-blur">
            <div className="mx-auto flex max-w-6xl items-center gap-6 px-5 py-3.5">
              <Link href="/" className="font-display text-[24px] font-bold tracking-tight">
                alder
              </Link>
              <nav className="hidden gap-1 text-[14.5px] md:flex" aria-label="Shop">
                {NAV.map(([href, label]) => (
                  <Link key={href} href={href} className="rounded-full px-3 py-1.5 hover:bg-black/5">
                    {label}
                  </Link>
                ))}
              </nav>
              <div className="ml-auto flex items-center gap-1 text-[14.5px]">
                <Link href="/help" className="rounded-full px-3 py-1.5 hover:bg-black/5">
                  Help
                </Link>
                {customer ? (
                  <Link href="/account" className="rounded-full px-3 py-1.5 hover:bg-black/5">
                    {customer.name.split(' ')[0]}
                  </Link>
                ) : (
                  <Link href="/sign-in" className="rounded-full px-3 py-1.5 hover:bg-black/5">
                    Sign in
                  </Link>
                )}
                <CartLink />
              </div>
            </div>
          </header>
          {process.env.ALDER_OFFLINE && (
            <div role="status" className="bg-amber-100 px-4 py-2 text-center text-[13px] text-amber-900">
              Offline demo: the support assistant is switched off. Recorded sessions are in the Keel console.
            </div>
          )}
          <main>{children}</main>
          <footer className="mt-24 border-t border-line">
            <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 text-[14px] text-muted sm:grid-cols-3">
              <div>
                <div className="font-display text-[20px] font-bold text-ink">alder</div>
                <p className="mt-2 max-w-[32ch]">Tools and coffee for better brewing at home. Portland, Oregon.</p>
              </div>
              <div className="space-y-1.5">
                <p className="font-medium text-ink">Support</p>
                <Link href="/help" className="block hover:text-ink">Shipping & returns</Link>
                <Link href="/account" className="block hover:text-ink">Order status</Link>
                <a href="mailto:help@aldercoffee.co" className="block hover:text-ink">help@aldercoffee.co</a>
              </div>
              <div className="space-y-1.5">
                <p className="font-medium text-ink">Shop</p>
                <Link href="/shop" className="block hover:text-ink">All products</Link>
                <Link href="/shop?category=coffee" className="block hover:text-ink">Coffee subscriptions</Link>
              </div>
            </div>
          </footer>
          <SupportChat customerName={customer?.name ?? null} />
          {/* Pseudonymous id only: no email or name leaves the store for analytics. */}
          {customer && <Identify id={customer.id} />}
        </CartProvider>
      </body>
    </html>
  );
}
