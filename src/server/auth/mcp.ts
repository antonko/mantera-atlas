import * as oidc from 'openid-client';
import type { Pool } from 'pg';
import { type AccessLevel, tokenHash } from '@/server/db/auth';
import {
  nextMcpDecision,
  saveMcpGrant,
  withMcpGrant,
} from '@/server/db/mcp-grants';
import { findMcpKey } from '@/server/db/mcp-keys';
import { DomainError } from '@/server/domain/errors';
import { oidcConfig } from '@/server/env';
import { logError } from '@/server/log-error';
import {
  accessLevel,
  decryptProviderToken,
  discover,
  encryptProviderToken,
  identityBinding,
} from './provider';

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
  const result = await withMcpGrant(
    pool,
    key.user_id,
    async (client, grant, now) => {
      if (!grant) return reauthenticate();
      if (grant.rights_valid_until > now)
        return grant.access_level ?? forbidden();
      if (!grant.refresh_token_encrypted) return reauthenticate();
      const binding = identityBinding(key);
      const seq = await nextMcpDecision(client);
      let encrypted = grant.refresh_token_encrypted;
      try {
        const provider = await discover(config);
        const tokens = await oidc.refreshTokenGrant(
          provider,
          decryptProviderToken(encrypted, binding),
        );
        if (tokens.refresh_token)
          encrypted = encryptProviderToken(tokens.refresh_token, binding);
        // Ротацию нужно сохранить даже при отказе групп или ошибке UserInfo.
        await saveMcpGrant(client, key.user_id, {
          refresh_token_encrypted: encrypted,
          access_level: null,
          rights_valid_until: now,
          decision_seq: seq,
        });
        const claims = tokens.claims();
        if (claims && (claims.iss !== key.issuer || claims.sub !== key.subject))
          throw new Error('PROVIDER_IDENTITY_CHANGED');
        const user = await oidc.fetchUserInfo(
          provider,
          tokens.access_token,
          key.subject,
        );
        const level = accessLevel(
          user[config.groupsClaim],
          config.reader,
          config.editor,
        );
        const until = new Date(
          Math.min(
            now.getTime() + 300_000,
            Date.now() + (tokens.expires_in ?? 300) * 1000,
          ),
        );
        await saveMcpGrant(client, key.user_id, {
          refresh_token_encrypted: encrypted,
          access_level: level,
          rights_valid_until: until,
          decision_seq: seq,
        });
        if (until.getTime() <= Date.now()) return reauthenticate();
        return level ?? forbidden();
      } catch (error) {
        if (
          error instanceof oidc.ResponseBodyError &&
          error.error === 'invalid_grant'
        ) {
          await saveMcpGrant(client, key.user_id, {
            refresh_token_encrypted: null,
            access_level: null,
            rights_valid_until: now,
            decision_seq: seq,
          });
          return reauthenticate();
        }
        logError('MCP_RIGHTS_REFRESH_FAILED', error, 'refresh');
        return new DomainError(503, {
          code: 'MCP_RIGHTS_UNAVAILABLE',
          message: 'Не удалось подтвердить права MCP. Повторите запрос позже.',
        });
      }
    },
  );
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
