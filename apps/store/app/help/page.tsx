import type { Metadata } from 'next';
import { OpenChatButton } from '@/components/SupportChat';

export const metadata: Metadata = { title: 'Help' };

const FAQ: Array<[string, string]> = [
  ['When will my order ship?', 'Orders placed before 2pm PT ship the same business day; everything else ships the next business day. Standard delivery takes 3–5 business days. Express (2-day) is $14.'],
  ['How do returns work?', 'Unused items can be returned within 30 days of delivery for a full refund. Return shipping is free for defective items; otherwise $7.50 is deducted from the refund. Opened coffee can’t be returned.'],
  ['When will I get my refund?', 'Refunds reach your original payment method 5–7 business days after we receive the return.'],
  ['What does the warranty cover?', 'Grinders, kettles and espresso machines have a two-year warranty against manufacturing defects.'],
  ['Can I pause my coffee subscription?', 'Yes. Pause, skip or cancel any time before the next roast date from your account.'],
];

export default function Help() {
  return (
    <div className="mx-auto max-w-3xl px-5 pt-10">
      <h1 className="font-display text-[40px] font-bold tracking-tight">How can we help?</h1>
      <p className="mt-2 text-[16.5px] text-muted">Most questions are answered in chat within seconds. Our team replies to email within 4 business hours.</p>
      <div className="mt-6"><OpenChatButton>Chat with support</OpenChatButton></div>
      <dl className="mt-10 divide-y divide-line border-y border-line">
        {FAQ.map(([q, a]) => (
          <div key={q} className="py-5">
            <dt className="font-display text-[18px] font-semibold">{q}</dt>
            <dd className="mt-1.5 text-[15.5px] leading-relaxed text-muted">{a}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
