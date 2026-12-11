import { NextResponse, type NextRequest } from 'next/server';
import { analyzeConversation, analyzePending, friendlyError } from '@/lib/analysis';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Manual review: one conversation, or every idle unreviewed one. Not subject to the automatic budget. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { conversationId?: string; idleMs?: number };
  try {
    if (body.conversationId) {
      const a = await analyzeConversation(body.conversationId, 'manual');
      return NextResponse.json({ analyzed: a ? 1 : 0 });
    }
    return NextResponse.json(await analyzePending({ idleMs: body.idleMs ?? 30_000 }));
  } catch (e) {
    return NextResponse.json({ error: friendlyError(e) }, { status: 500 });
  }
}
