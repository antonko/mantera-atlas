import type { Pool } from 'pg';
import { z } from 'zod';
import { opaqueToken, tokenHash } from '@/server/db/auth';
import { deleteMcpKey, readMcpKey, writeMcpKey } from '@/server/db/mcp-keys';
import { logMcp, mcpRequestId } from '@/server/log-mcp';
import { DomainError } from './errors';

const expectedKeySchema = z.uuid().nullable();

export async function getMcpKey(pool: Pool, userId: string) {
  const key = await readMcpKey(pool, userId);
  return key ? { id: key.id, created_at: key.created_at.toISOString() } : null;
}

export async function issueMcpKey(
  pool: Pool,
  userId: string,
  rawExpectedId: unknown,
) {
  const started = performance.now();
  const expectedId = expectedKeySchema.parse(rawExpectedId);
  const token = `atlas_mcp_${opaqueToken()}`;
  const key = await writeMcpKey(pool, userId, tokenHash(token), expectedId);
  if (!key)
    throw new DomainError(409, {
      code: 'MCP_KEY_CONFLICT',
      message:
        'Ключ уже изменён в другой вкладке. Обновите страницу и повторите действие.',
    });
  logMcp('MCP_KEY', {
    request_id: mcpRequestId(),
    user_id: userId,
    key_id: key.id,
    operation: expectedId === null ? 'issue' : 'replace',
    outcome: 'success',
    status: 200,
    duration_ms: Math.round(performance.now() - started),
  });
  return {
    token,
    key: { id: key.id, created_at: key.created_at.toISOString() },
  };
}

export async function revokeMcpKey(
  pool: Pool,
  userId: string,
  expectedId: unknown,
) {
  const started = performance.now();
  const id = z.uuid().parse(expectedId);
  if (!(await deleteMcpKey(pool, userId, id)))
    throw new DomainError(409, {
      code: 'MCP_KEY_CONFLICT',
      message: 'Ключ уже изменён. Обновите страницу и повторите действие.',
    });
  logMcp('MCP_KEY', {
    request_id: mcpRequestId(),
    user_id: userId,
    key_id: id,
    operation: 'revoke',
    outcome: 'success',
    status: 200,
    duration_ms: Math.round(performance.now() - started),
  });
}
