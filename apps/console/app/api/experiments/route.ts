import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { startExperiment } from '@/lib/experiments';

export const dynamic = 'force-dynamic';

const Body = z.object({ versionId: z.string(), share: z.number().min(0.05).max(0.95).optional(), metric: z.string().optional() });

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'versionId is required' }, { status: 400 });
  try {
    const e = startExperiment({ treatmentVersionId: parsed.data.versionId, share: parsed.data.share, metric: parsed.data.metric });
    return NextResponse.json({ id: e.id });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 409 });
  }
}
