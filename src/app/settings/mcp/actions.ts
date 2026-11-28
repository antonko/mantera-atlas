'use server';

import { requireAccess } from '@/server/auth/session';
import { getDatabasePool } from '@/server/db/client';
import { reportPublicError } from '@/server/domain/errors';
import {
  issueMcpKey,
  revokeMcpKey as revokeKey,
} from '@/server/domain/mcp-keys';
import { logMcp, mcpRequestId } from '@/server/log-mcp';

export async function generateMcpKey(expectedId: unknown) {
  const started = performance.now();
  let userId: string | undefined;
  try {
    const user = await requireAccess();
    userId = user.id;
    const value = await issueMcpKey(getDatabasePool(), user.id, expectedId);
    return { ok: true as const, value };
  } catch (error) {
    const failure = reportPublicError(
      error,
      'MCP_KEY_ISSUE_FAILED',
      'generateMcpKey',
    );
    logMcp('MCP_KEY', {
      request_id: mcpRequestId(),
      user_id: userId,
      operation: expectedId === null ? 'issue' : 'replace',
      outcome:
        failure.status === 401 || failure.status === 403 ? 'denied' : 'error',
      status: failure.status,
      duration_ms: Math.round(performance.now() - started),
    });
    return { ok: false as const, ...failure };
  }
}

export async function revokeMcpKey(expectedId: unknown) {
  const started = performance.now();
  let userId: string | undefined;
  try {
    const user = await requireAccess();
    userId = user.id;
    await revokeKey(getDatabasePool(), user.id, expectedId);
    return { ok: true as const };
  } catch (error) {
    const failure = reportPublicError(
      error,
      'MCP_KEY_REVOKE_FAILED',
      'revokeMcpKey',
    );
    logMcp('MCP_KEY', {
      request_id: mcpRequestId(),
      user_id: userId,
      operation: 'revoke',
      outcome:
        failure.status === 401 || failure.status === 403 ? 'denied' : 'error',
      status: failure.status,
      duration_ms: Math.round(performance.now() - started),
    });
    return { ok: false as const, ...failure };
  }
}
