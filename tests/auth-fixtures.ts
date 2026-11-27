import type { Pool } from 'pg';
import { vi } from 'vitest';
import {
  type AccessLevel,
  acceptIdentity,
  beginAttempt,
  consumeAttempt,
  type Identity,
  opaqueToken,
  tokenHash,
} from '@/server/db/auth';

export let browserToken: string | undefined;
export function setTestCookie(value?: string) {
  browserToken = value;
}
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (key: string) =>
      key === 'atlas_session' && browserToken
        ? { value: browserToken }
        : undefined,
    has: () => !!browserToken,
  }),
  headers: async () => new Headers(),
}));

export async function attempt(pool: Pool, original?: string) {
  const browser = opaqueToken(),
    state = opaqueToken();
  await beginAttempt(
    pool,
    {
      state,
      browser_hash: tokenHash(browser),
      nonce: opaqueToken(),
      verifier: opaqueToken(),
      return_path: '/',
    },
    original,
  );
  const result = await consumeAttempt(pool, state, browser);
  if (!result) throw new Error('TEST_ATTEMPT_MISSING');
  return result;
}
export async function loginAs(
  pool: Pool,
  level: AccessLevel = 'editor',
  identity: Identity = {
    issuer: 'test',
    subject: 'editor',
    name: 'Тестовый редактор',
  },
) {
  const result = await acceptIdentity(
    pool,
    await attempt(pool),
    identity,
    level,
    Date.now() / 1000 + 3600,
  );
  setTestCookie(result.token);
  return result;
}
