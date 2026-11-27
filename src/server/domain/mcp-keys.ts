import type { Pool } from 'pg';
import { z } from 'zod';
import { opaqueToken, tokenHash } from '@/server/db/auth';
import { readMcpKey, writeMcpKey } from '@/server/db/mcp-keys';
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
  const expectedId = expectedKeySchema.parse(rawExpectedId);
  const token = `atlas_mcp_${opaqueToken()}`;
  const key = await writeMcpKey(pool, userId, tokenHash(token), expectedId);
  if (!key)
    throw new DomainError(409, {
      code: 'MCP_KEY_CONFLICT',
      message:
        'Ключ уже изменён в другой вкладке. Обновите страницу и повторите действие.',
    });
  return {
    token,
    key: { id: key.id, created_at: key.created_at.toISOString() },
  };
}
