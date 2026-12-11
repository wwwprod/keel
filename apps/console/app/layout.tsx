import type { Metadata } from 'next';
import { Suspense } from 'react';
import './globals.css';
import { Nav } from '@/components/client';

export const metadata: Metadata = {
  title: { default: 'Keel', template: '%s · Keel' },
  description: 'Conversation analytics and prompt experiments for AI agents.',
};

function Mark() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
      <rect width="22" height="22" rx="5" fill="#1f4e5f" />
      <path d="M5 8.5h12l-2.2 5.2a2 2 0 0 1-1.84 1.2H9.04a2 2 0 0 1-1.84-1.2L5 8.5Z" fill="#fff" />
      <path d="M11 4v4.5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={process.env.KEEL_RECORDED ? 'recorded' : undefined}>
        <div className="flex min-h-screen">
          <aside className="hidden w-[216px] shrink-0 border-r border-line bg-panel md:block">
            <div className="sticky top-0 flex h-screen flex-col px-3 py-4">
            <div className="mb-5 flex items-center gap-2 px-2">
              <Mark />
              <span className="text-[15px] font-semibold tracking-tight">Keel</span>
            </div>
            <div className="mb-4 rounded-md border border-line px-3 py-2">
              <div className="text-[13px] font-medium">Alder Coffee Supply</div>
              <div className="text-[12px] text-ink-3">Support assistant</div>
            </div>
            <Suspense>
              <Nav />
            </Suspense>
            <div className="mt-auto px-2 text-[12px] text-ink-3">
              <a href="http://localhost:3000" className="hover:text-ink" target="_blank" rel="noreferrer">
                Open storefront
              </a>
            </div>
            </div>
          </aside>
          <main className="min-w-0 flex-1 px-5 py-6 md:px-8">
            {process.env.KEEL_RECORDED && (
              <div role="status" className="mb-5 rounded-md border border-warn/40 bg-warn/10 px-4 py-2.5 text-[13px] text-warn-ink">
                <strong className="font-semibold">Recorded demo data.</strong> Captured {process.env.KEEL_RECORDED_AT ?? 'earlier'} from a real run. Nothing on these pages is happening now. It is
                read-only: reviews, drafts, replays and publishing are turned off.
              </div>
            )}
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
