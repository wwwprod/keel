import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { friendlyError } from '@/lib/analysis';
import { db } from '@/lib/db';
import { getVersion } from '@/lib/prompts';
import { toAnalysis } from '@/lib/queries';
import { runCaseReplay, runReplay } from '@/lib/replay';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const Body = z.object({ conversationId: z.string().optional(), samples: z.number().int().min(1).max(5).optional() }).optional();

/**
 * With conversationId: replays that one saved case against baseline and candidate (several samples).
 * Without: the alpha's batch replay over past failures.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const body = Body.safeParse(await req.json().catch(() => undefined));
  const opts = body.success ? body.data : undefined;
  try {
    if (opts?.conversationId) {
      const v = getVersion(id);
      const row = db().prepare('SELECT * FROM analyses WHERE conversation_id = ?').get(opts.conversationId) as Record<string, unknown> | undefined;
      const finding = row && v?.source_finding ? (toAnalysis(row).findings[v.source_finding.index] ?? null) : null;
      return NextResponse.json(await runCaseReplay(id, opts.conversationId, opts.samples ?? 5, finding));
    }
    return NextResponse.json(await runReplay(id));
  } catch (e) {
    return NextResponse.json({ error: friendlyError(e) }, { status: 500 });
  }
}
