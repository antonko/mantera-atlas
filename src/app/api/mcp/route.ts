export const dynamic = 'force-dynamic';

function forbidden(_request: Request) {
  return new Response(null, {
    status: 403,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export { forbidden as GET, forbidden as POST, forbidden as DELETE };
