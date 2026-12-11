import { NextResponse, type NextRequest } from 'next/server';
import { endExperiment } from '@/lib/experiments';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { decision?: string };
  if (body.decision !== 'ship' && body.decision !== 'stop') return NextResponse.json({ error: 'decision must be ship or stop' }, { status: 400 });
  try {
    endExperiment(id, body.decision);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409 });
  }
}
