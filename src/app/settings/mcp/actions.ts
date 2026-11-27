'use server';

import { requireAccess } from '@/server/auth/session';
import { getDatabasePool } from '@/server/db/client';
import { reportPublicError } from '@/server/domain/errors';
import { issueMcpKey } from '@/server/domain/mcp-keys';

export async function generateMcpKey(expectedId: unknown) {
  try {
    const user = await requireAccess();
    const value = await issueMcpKey(getDatabasePool(), user.id, expectedId);
    return { ok: true as const, value };
  } catch (error) {
    return {
      ok: false as const,
      ...reportPublicError(error, 'MCP_KEY_ISSUE_FAILED', 'generateMcpKey'),
    };
  }
}
