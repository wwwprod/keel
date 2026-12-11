import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { reply } from '@/lib/agent';
import { customerByEmail, db, type Customer } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const Body = z.object({
  prompt: z.string().min(10),
  model: z.string().optional(),
  /** Tool names the version enables. Omitted or null means the default (alpha) tool set. */
  tools: z.array(z.string()).nullable().optional(),
  customerId: z.string().nullable().optional(),
  /** Older Keel builds sent the email. Still accepted. */
  customerEmail: z.string().nullable().optional(),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() })).min(1),
  /** The page the customer was on when they sent the replayed message, so the agent sees the same context. */
  page: z.string().max(200).nullable().optional(),
});

/**
 * Replay target for Keel: runs the production agent with a given prompt and tool set,
 * with writes disabled (no returns, tickets, cancellations or subscription changes are saved)
 * and no tracing. Returns the reply and every tool call the agent made.
 */
export async function POST(req: NextRequest) {
  if (req.headers.get('x-keel-key') !== (process.env.KEEL_SECRET_KEY || 'sk_alder_live_3f8b52c6e4a1')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const { prompt, model, tools, customerId, customerEmail, messages, page } = parsed.data;
  const customer = customerId
    ? ((db().prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as Customer | undefined) ?? null)
    : customerEmail
      ? customerByEmail(customerEmail)
      : null;
  try {
    const { text, tools: runs } = await reply({
      sessionId: 'replay',
      conversationId: 'replay',
      messages,
      customer,
      page: page ?? null,
      promptOverride: { content: prompt, model: model ?? 'gpt-5.4-mini', tools: tools ?? null },
      dryRun: true,
    });
    return NextResponse.json({ reply: text, tools: runs, dryRun: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'replay failed' }, { status: 502 });
  }
}
