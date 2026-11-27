import { type NextRequest, NextResponse } from 'next/server';
import { sessionCookie } from '@/server/auth/session';
import { revokeSession } from '@/server/db/auth';
import { getDatabasePool } from '@/server/db/client';
export async function POST(request: NextRequest) {
  if (
    !process.env.ATLAS_ORIGIN ||
    request.headers.get('origin') !== process.env.ATLAS_ORIGIN
  )
    return new Response(null, { status: 403 });
  const token = request.cookies.get(sessionCookie)?.value;
  if (token) await revokeSession(getDatabasePool(), token);
  const response = new NextResponse(null, {
    status: 303,
    headers: { Location: '/login', 'Cache-Control': 'private, no-store' },
  });
  response.cookies.delete(sessionCookie);
  for (const { name } of request.cookies.getAll())
    if (name.startsWith('atlas_oidc_')) response.cookies.delete(name);
  return response;
}
