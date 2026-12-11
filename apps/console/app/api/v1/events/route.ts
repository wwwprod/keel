import { NextResponse, type NextRequest } from 'next/server';
import { authenticate, BatchSchema, ingest } from '@/lib/ingest';

export const dynamic = 'force-dynamic';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, x-keel-key',
  'access-control-max-age': '86400',
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/** Batched event ingest for the browser snippet (pk_) and server SDK (sk_). */
export async function POST(req: NextRequest) {
  const key = req.headers.get('x-keel-key') ?? req.nextUrl.searchParams.get('key');
  const auth = authenticate(key);
  if (!auth) return NextResponse.json({ error: 'Invalid or missing project key' }, { status: 401, headers: CORS });

  let raw: unknown;
  try {
    // sendBeacon posts text/plain, so parse the body ourselves.
    raw = JSON.parse(await req.text());
  } catch {
    return NextResponse.json({ error: 'Body must be JSON' }, { status: 400, headers: CORS });
  }
  const parsed = BatchSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid batch', issues: parsed.error.issues.slice(0, 5) }, { status: 400, headers: CORS });
  }
  const result = ingest(parsed.data.events, auth);
  return NextResponse.json(result, { headers: CORS });
}
