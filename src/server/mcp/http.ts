import {
  createMcpHandler,
  readRequestBody,
} from '@modelcontextprotocol/server';
import {
  authenticateMcp,
  McpAccessError,
  type McpPrincipal,
} from '@/server/auth/mcp';
import { getDatabasePool } from '@/server/db/client';
import { DomainError, reportPublicError } from '@/server/domain/errors';
import { oidcConfig } from '@/server/env';
import { logMcp, mcpRequestId } from '@/server/log-mcp';
import { createInfrastructureServer, toolAccess } from './infrastructure';

export async function handleMcp(request: Request) {
  const requestId = mcpRequestId(),
    started = performance.now();
  let principal: McpPrincipal | undefined;
  let deniedIdentity: { user_id: string; key_id: string } | undefined;
  let response: Response;
  try {
    principal = await authenticateMcp(
      getDatabasePool(),
      request.headers.get('authorization'),
    );
    const base = new URL(oidcConfig().origin);
    const origin = request.headers.get('origin');
    const host = request.headers.get('host') ?? new URL(request.url).host;
    if (host !== base.host || (origin !== null && origin !== base.origin))
      throw new DomainError(403, {
        code: 'FORBIDDEN',
        message: 'Источник запроса не разрешён.',
      });
    let parsedBody: unknown;
    let tool: string | undefined;
    if (request.method === 'POST') {
      const body = await readRequestBody(request);
      if (body.tooLarge)
        throw new DomainError(413, {
          code: 'REQUEST_TOO_LARGE',
          message: 'Слишком большой запрос MCP.',
        });
      parsedBody = JSON.parse(body.text);
      if (
        parsedBody &&
        typeof parsedBody === 'object' &&
        'method' in parsedBody &&
        parsedBody.method === 'tools/call'
      ) {
        const params = 'params' in parsedBody ? parsedBody.params : null;
        const name =
          params && typeof params === 'object' && 'name' in params
            ? params.name
            : null;
        tool =
          typeof name === 'string' && Object.hasOwn(toolAccess, name)
            ? name
            : 'unknown';
      }
    }
    // Медленная передача тела не продлевает допуск по устаревшим правам.
    if (request.method === 'POST')
      principal = await authenticateMcp(
        getDatabasePool(),
        request.headers.get('authorization'),
      );
    const user = principal;
    const handler = createMcpHandler(
      () => createInfrastructureServer(getDatabasePool(), user),
      { onerror: () => {} },
    );
    response = await handler.fetch(request, { parsedBody });
    if (tool) {
      // Только конечный ответ инструмента; каталог/аргументы никогда не попадают в журнал.
      const text = await response.text();
      let status = response.status;
      try {
        const payload = JSON.parse(
          text.startsWith('event:') || text.startsWith('data:')
            ? (text
                .split('\n')
                .find((line) => line.startsWith('data: '))
                ?.slice(6) ?? '{}')
            : text,
        );
        if (payload.error || payload.result?.isError === true) {
          let code: unknown;
          try {
            code = JSON.parse(payload.result?.content?.[0]?.text ?? '{}').error
              ?.code;
          } catch {}
          status =
            code === 'FORBIDDEN'
              ? 403
              : code === 'SERVICE_UNAVAILABLE'
                ? 503
                : code === 'REVISION_CONFLICT'
                  ? 409
                  : 400;
        }
      } catch {
        status = 400;
      }
      logMcp('MCP_TOOL', {
        request_id: requestId,
        user_id: user.id,
        key_id: user.key_id,
        operation: tool,
        outcome: status < 400 ? 'success' : status === 403 ? 'denied' : 'error',
        status,
        duration_ms: Math.round(performance.now() - started),
      });
      response = new Response(text, {
        status: response.status,
        headers: response.headers,
      });
    }
  } catch (error) {
    if (error instanceof McpAccessError) deniedIdentity = error;
    const failure = reportPublicError(error, 'MCP_REQUEST_FAILED', 'mcp');
    response = Response.json(
      { error: failure.error },
      { status: failure.status },
    );
    if (failure.status === 401)
      response.headers.set('WWW-Authenticate', 'Bearer realm="Atlas MCP"');
  }
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Request-Id', requestId);
  logMcp('MCP_REQUEST', {
    request_id: requestId,
    user_id: principal?.id ?? deniedIdentity?.user_id,
    key_id: principal?.key_id ?? deniedIdentity?.key_id,
    operation: 'http',
    outcome:
      response.status < 400
        ? 'success'
        : response.status < 500
          ? 'denied'
          : 'error',
    status: response.status,
    duration_ms: Math.round(performance.now() - started),
  });
  return response;
}
