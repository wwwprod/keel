import { NextResponse, type NextRequest } from 'next/server';

/**
 * With KEEL_RECORDED set, the console serves recorded data read-only. Every write to the API is
 * refused here, so nothing a presenter clicks can change the snapshot or pass recorded results off as new.
 */
export function proxy(req: NextRequest) {
  if (process.env.KEEL_RECORDED && req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    return NextResponse.json({ error: 'Recorded mode is read-only. Nothing was changed.' }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: '/api/:path*' };
