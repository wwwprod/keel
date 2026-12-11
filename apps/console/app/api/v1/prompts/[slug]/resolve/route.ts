import { NextResponse, type NextRequest } from 'next/server';
import { authenticate } from '@/lib/ingest';
import { resolveForSession } from '@/lib/experiments';

export const dynamic = 'force-dynamic';

/** Which prompt version should this session get? Server key only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const auth = authenticate(req.headers.get('x-keel-key'));
  if (!auth || auth.kind !== 'secret') return NextResponse.json({ error: 'Server key required' }, { status: 401 });
  const { slug } = await ctx.params;
  const sessionId = req.nextUrl.searchParams.get('sessionId');
  if (!sessionId) return NextResponse.json({ error: 'sessionId is required' }, { status: 400 });
  try {
    return NextResponse.json(resolveForSession(slug, sessionId));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'not found' }, { status: 404 });
  }
}
