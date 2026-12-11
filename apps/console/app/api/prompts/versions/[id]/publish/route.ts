import { NextResponse } from 'next/server';
import { publishVersion } from '@/lib/prompts';
import { runningExperiment } from '@/lib/experiments';
import { getVersion } from '@/lib/prompts';

export const dynamic = 'force-dynamic';

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const v = getVersion(id);
  if (!v) return NextResponse.json({ error: 'Version not found' }, { status: 404 });
  if (runningExperiment(v.prompt_id)) return NextResponse.json({ error: 'Stop the running experiment before publishing directly.' }, { status: 409 });
  publishVersion(id);
  return NextResponse.json({ ok: true });
}
