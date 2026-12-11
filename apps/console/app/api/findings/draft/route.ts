import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { draftFromFinding } from '@/lib/fixes';
import { friendlyError } from '@/lib/analysis';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const Body = z.object({ conversationId: z.string().min(1), index: z.number().int().min(0) });

/** Drafts a candidate version from one finding. Never publishes. */
export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  try {
    const v = await draftFromFinding(parsed.data.conversationId, parsed.data.index);
    return NextResponse.json({ id: v.id, version: v.version });
  } catch (e) {
    return NextResponse.json({ error: friendlyError(e) }, { status: 422 });
  }
}
