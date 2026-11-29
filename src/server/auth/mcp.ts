import type { Pool } from 'pg';
import { type AccessLevel, tokenHash } from '@/server/db/auth';
import { findMcpKey } from '@/server/db/mcp-keys';
import { DomainError } from '@/server/domain/errors';
import { oidcConfig } from '@/server/env';
import { confirmProviderRights } from './provider-grant';

export type McpPrincipal = {
  id: string;
  display_name: string;
  access_level: AccessLevel;
  key_id: string;
};
export class McpAccessError extends DomainError {
  constructor(
    error: DomainError,
    public user_id: string,
    public key_id: string,
  ) {
    super(error.status, error.body);
  }
}
const invalidKey = () =>
  new DomainError(401, {
    code: 'MCP_KEY_REQUIRED',
    message: 'Требуется действующий персональный ключ MCP.',
  });
const reauthenticate = () =>
  new DomainError(403, {
    code: 'MCP_REAUTHENTICATION_REQUIRED',
    message: 'Войдите в Atlas заново, чтобы подтвердить доступ MCP.',
  });
const forbidden = () =>
  new DomainError(403, {
    code: 'FORBIDDEN',
    message: 'У владельца ключа нет доступа к каталогу.',
  });

export async function authenticateMcp(
  pool: Pool,
  authorization: string | null,
): Promise<McpPrincipal> {
  const match = /^Bearer (atlas_mcp_[\w-]{43})$/i.exec(authorization ?? '');
  if (!match) throw invalidKey();
  const hash = tokenHash(match[1]);
  const key = await findMcpKey(pool, hash);
  if (!key) throw invalidKey();
  const config = oidcConfig();
  if (key.issuer !== config.issuer) throw invalidKey();
  const decision = await confirmProviderRights(pool, key.user_id, key);
  const result =
    decision.kind === 'confirmed'
      ? (decision.access_level ?? forbidden())
      : decision.kind === 'unavailable'
        ? new DomainError(503, {
            code: 'MCP_RIGHTS_UNAVAILABLE',
            message:
              'Не удалось подтвердить права MCP. Повторите запрос позже.',
          })
        : reauthenticate();
  if (result instanceof DomainError)
    throw new McpAccessError(result, key.user_id, key.id);
  if (!(await findMcpKey(pool, hash))) throw invalidKey();
  return {
    id: key.user_id,
    display_name: key.display_name,
    key_id: key.id,
    access_level: result,
  };
}
