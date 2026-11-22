import { createMcpHandler } from '@modelcontextprotocol/server';
import { getDatabasePool } from '@/server/db/client';
import { logError } from '@/server/log-error';
import { createInfrastructureServer } from '@/server/mcp/infrastructure';

const handler = createMcpHandler(
  (ctx) =>
    createInfrastructureServer(
      getDatabasePool(),
      ctx.requestInfo?.headers.get('x-atlas-agent') ?? null,
    ),
  {
    onerror(error) {
      logError('MCP_REQUEST_FAILED', error);
    },
  },
);

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return handler.fetch(request);
}

export function POST(request: Request) {
  return handler.fetch(request);
}

export function DELETE(request: Request) {
  return handler.fetch(request);
}
