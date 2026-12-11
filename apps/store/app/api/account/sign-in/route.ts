import { NextResponse, type NextRequest } from 'next/server';
import { customerByEmail } from '@/lib/db';
import { COOKIE } from '@/lib/session';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  const c = body.email ? customerByEmail(body.email) : null;
  if (!c || body.password !== (process.env.STORE_DEV_PASSWORD || 'alder-dev')) {
    return NextResponse.json({ error: 'That email and password don’t match an account.' }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true, name: c.name });
  res.cookies.set(COOKIE, c.id, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 30 });
  return res;
}
