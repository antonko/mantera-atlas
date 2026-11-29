import * as oidc from 'openid-client';
import type { Pool } from 'pg';
import {
  type McpGrant,
  nextMcpDecision,
  saveMcpGrant,
  withMcpGrant,
} from '@/server/db/mcp-grants';
import { oidcConfig } from '@/server/env';
import { logError } from '@/server/log-error';
import {
  accessLevel,
  decryptProviderToken,
  discover,
  encryptProviderToken,
  identityBinding,
} from './provider';

type ProviderDecision =
  | ({ kind: 'confirmed' } & Pick<
      McpGrant,
      'access_level' | 'rights_valid_until' | 'decision_seq'
    >)
  | { kind: 'reauthenticate' }
  | { kind: 'unavailable' };

export async function confirmProviderRights(
  pool: Pool,
  userId: string,
  identity: { issuer: string; subject: string },
): Promise<ProviderDecision> {
  if (identity.issuer !== process.env.OIDC_ISSUER)
    return { kind: 'reauthenticate' };
  return withMcpGrant(pool, userId, async (client, grant, now) => {
    if (!grant) return { kind: 'reauthenticate' };
    if (grant.rights_valid_until > now)
      return {
        kind: 'confirmed',
        access_level: grant.access_level,
        rights_valid_until: grant.rights_valid_until,
        decision_seq: grant.decision_seq,
      };
    if (!grant.refresh_token_encrypted) return { kind: 'reauthenticate' };
    const binding = identityBinding(identity);
    const seq = await nextMcpDecision(client);
    let encrypted = grant.refresh_token_encrypted;
    const decision = {
      access_level: null,
      rights_valid_until: now,
      decision_seq: seq,
    };
    try {
      const config = oidcConfig();
      const provider = await discover(config);
      const requestedAt = Date.now();
      const tokens = await oidc.refreshTokenGrant(
        provider,
        decryptProviderToken(encrypted, binding),
      );
      if (tokens.refresh_token)
        encrypted = encryptProviderToken(tokens.refresh_token, binding);
      // Ротацию нужно сохранить даже при отказе групп или ошибке UserInfo.
      await saveMcpGrant(client, userId, {
        ...decision,
        refresh_token_encrypted: encrypted,
      });
      const claims = tokens.claims();
      if (
        claims &&
        (claims.iss !== identity.issuer || claims.sub !== identity.subject)
      )
        throw new Error('PROVIDER_IDENTITY_CHANGED');
      const user = await oidc.fetchUserInfo(
        provider,
        tokens.access_token,
        identity.subject,
      );
      const groups = user[config.groupsClaim];
      if (
        !Array.isArray(groups) ||
        !groups.every((group) => typeof group === 'string')
      )
        return { kind: 'unavailable' };
      const verified = {
        ...decision,
        access_level: accessLevel(groups, config.reader, config.editor),
        rights_valid_until: new Date(
          Math.min(
            now.getTime() + 300_000,
            requestedAt + (tokens.expires_in ?? 300) * 1000,
            claims?.exp ? claims.exp * 1000 : Infinity,
          ),
        ),
      };
      await saveMcpGrant(client, userId, {
        ...verified,
        refresh_token_encrypted: encrypted,
      });
      return verified.rights_valid_until.getTime() > Date.now()
        ? { kind: 'confirmed', ...verified }
        : { kind: 'reauthenticate' };
    } catch (error) {
      if (
        error instanceof oidc.ResponseBodyError &&
        error.error === 'invalid_grant'
      ) {
        await saveMcpGrant(client, userId, {
          ...decision,
          refresh_token_encrypted: null,
        });
        return { kind: 'reauthenticate' };
      }
      logError('OIDC_RIGHTS_REFRESH_FAILED', error, 'refresh');
      return { kind: 'unavailable' };
    }
  });
}
