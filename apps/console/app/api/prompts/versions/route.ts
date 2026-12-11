import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { activeVersion, createVersion, getPrompt } from '@/lib/prompts';

export const dynamic = 'force-dynamic';

const Body = z.object({ content: z.string().min(20), title: z.string().min(1).max(80), hypothesis: z.string().optional() });

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Title and prompt text are required' }, { status: 400 });
  const p = getPrompt('support-agent');
  const v = createVersion({
    promptId: p.id,
    content: parsed.data.content,
    origin: 'manual',
    title: parsed.data.title,
    hypothesis: parsed.data.hypothesis ?? null,
    parentVersionId: activeVersion(p.id).id,
  });
  return NextResponse.json({ id: v.id, version: v.version });
}
