import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { reply } from '@/lib/agent';
import { currentCustomer } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const Body = z.object({
  sessionId: z.string().min(4).max(64),
  conversationId: z.string().min(4).max(64),
  page: z.string().max(200).nullable().optional(),
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) }))
    .min(1)
    .max(40),
});

export async function POST(req: NextRequest) {
  if (process.env.ALDER_OFFLINE) {
    return NextResponse.json({ error: 'The assistant is switched off in this offline demo. Recorded sessions are in the Keel console.' }, { status: 503 });
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const { sessionId, conversationId, messages, page } = parsed.data;
  if (messages[messages.length - 1].role !== 'user') return NextResponse.json({ error: 'Last message must be from the customer' }, { status: 400 });
  try {
    const customer = await currentCustomer();
    const { text, prompt } = await reply({ sessionId, conversationId, messages, customer, page: page ?? null });
    return NextResponse.json({ reply: text, messageId: `m_${Date.now().toString(36)}`, promptVersion: prompt.version, variant: prompt.variant });
  } catch (e) {
    console.error('[support] reply failed', e);
    return NextResponse.json({ error: 'The assistant is unavailable right now. Email help@aldercoffee.co and we will reply within 4 business hours.' }, { status: 502 });
  }
}
