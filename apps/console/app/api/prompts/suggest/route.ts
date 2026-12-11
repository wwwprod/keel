import { NextResponse, type NextRequest } from 'next/server';
import { suggestCandidates } from '@/lib/suggest';
import { parseFilters } from '@/lib/queries';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { range?: string; traffic?: string; count?: number };
  try {
    const created = await suggestCandidates(parseFilters({ range: body.range ?? 'all', traffic: body.traffic ?? 'all' }), body.count ?? 3);
    return NextResponse.json({ created: created.map((v) => ({ id: v.id, version: v.version, title: v.title })) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
