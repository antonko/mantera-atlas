import { expect, test } from 'vitest';
import { accessLevel, returnPath } from '@/server/auth/oidc';
import {
  beginAttempt,
  consumeAttempt,
  opaqueToken,
  tokenHash,
} from '@/server/db/auth';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';

test('return path stays inside Atlas and retains the selected tab', () => {
  const origin = 'https://atlas.test';
  expect(returnPath('/services/shop-api?tab=history', origin)).toBe(
    '/services/shop-api?tab=history',
  );
  for (const path of [
    'https://other.test',
    '//other.test',
    '/\\other.test',
    'https://atlas.test//other.test',
  ])
    expect(returnPath(path, origin)).toBe('/');
});
test('groups require an exact string array and editor wins', () => {
  for (const [groups, expected] of [
    [['r'], 'reader'],
    [['w'], 'editor'],
    [['r', 'w'], 'editor'],
    [[], null],
    [undefined, null],
    ['r', null],
    [['r', 3], null],
    [['R'], null],
  ] as const)
    expect(accessLevel(groups, 'r', 'w')).toBe(expected);
});
test('only the bound browser can consume a live attempt once', async () => {
  const pool = createPool('TEST_DATABASE_URL');
  try {
    await applyMigrations(pool);
    const browser = opaqueToken();
    const data = {
      state: opaqueToken(),
      browser_hash: tokenHash(browser),
      verifier: opaqueToken(),
      nonce: opaqueToken(),
      return_path: '/',
    };
    await beginAttempt(pool, data);
    expect(await consumeAttempt(pool, data.state, 'other')).toBeUndefined();
    const attempts = await Promise.all([
      consumeAttempt(pool, data.state, browser),
      consumeAttempt(pool, data.state, browser),
    ]);
    expect(attempts.filter(Boolean)).toHaveLength(1);
    await beginAttempt(pool, data);
    await pool.query(
      "UPDATE oidc_attempts SET started_at=now()-interval '5 minutes' WHERE state=$1",
      [data.state],
    );
    expect(await consumeAttempt(pool, data.state, browser)).toBeUndefined();
  } finally {
    await pool.end();
  }
});
