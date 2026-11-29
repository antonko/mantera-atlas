import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import * as oidc from 'openid-client';
import type { AccessLevel } from '@/server/db/auth';
import { type oidcConfig, oidcTokenEncryptionKey } from '@/server/env';

export function accessLevel(
  groups: unknown,
  reader: string,
  editor: string,
): AccessLevel | null {
  if (
    !Array.isArray(groups) ||
    !groups.every((group) => typeof group === 'string')
  )
    return null;
  return groups.includes(editor)
    ? 'editor'
    : groups.includes(reader)
      ? 'reader'
      : null;
}

export async function discover(config: ReturnType<typeof oidcConfig>) {
  const client = await oidc.discovery(
    new URL(config.issuer),
    config.clientId,
    config.secret,
    undefined,
    {
      execute: config.local ? [oidc.allowInsecureRequests] : [],
      timeout: 5,
    },
  );
  oidc.enableNonRepudiationChecks(client);
  return client;
}

export function encryptProviderToken(token: string, identity: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', oidcTokenEncryptionKey(), iv);
  cipher.setAAD(Buffer.from(identity));
  const ciphertext = Buffer.concat([
    cipher.update(token, 'utf8'),
    cipher.final(),
  ]);
  return [
    'v1',
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}
export function decryptProviderToken(value: string, identity: string) {
  const [version, iv, tag, ciphertext, extra] = value.split('.');
  if (version !== 'v1' || !iv || !tag || !ciphertext || extra)
    throw new Error('PROVIDER_TOKEN_INVALID');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    oidcTokenEncryptionKey(),
    Buffer.from(iv, 'base64url'),
  );
  decipher.setAAD(Buffer.from(identity));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
export const identityBinding = (identity: {
  issuer: string;
  subject: string;
}) => JSON.stringify([identity.issuer, identity.subject]);
