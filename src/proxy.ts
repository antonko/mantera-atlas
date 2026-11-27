import { type NextRequest, NextResponse } from 'next/server';

const publicPaths = new Set([
  '/login',
  '/auth/login',
  '/auth/callback',
  '/auth/logout',
  '/api/health',
  '/api/mcp',
  '/icon.svg',
]);
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  const { pathname, search } = request.nextUrl;
  const path = pathname + search;
  headers.set('x-atlas-path', path);
  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    !request.cookies.has('atlas_session') &&
    !publicPaths.has(pathname)
  ) {
    const login = request.nextUrl.clone();
    login.pathname = '/login';
    login.search = new URLSearchParams({ returnTo: path }).toString();
    return NextResponse.redirect(login, {
      status: 307,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
export const config = { matcher: ['/((?!_next/).*)'] };
