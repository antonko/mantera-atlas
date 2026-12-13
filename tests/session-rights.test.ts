import { afterAll, beforeEach, expect, test } from 'vitest';
import {
  acceptIdentity,
  readSession,
  rejectRefresh,
  revokeSession,
  tokenHash,
} from '@/server/db/auth';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { attempt, loginAs } from './auth-fixtures';

const pool = createPool('TEST_DATABASE_URL');
const identity = { issuer: 'test', subject: 'editor', name: 'Редактор' };
const future = () => Date.now() / 1000 + 3600;
beforeEach(() => applyMigrations(pool));
afterAll(() => pool.end());

test('freshness is bounded by issuance, token expiry and the absolute lifetime', async () => {
  const a = await attempt(pool);
  const exp = Math.floor(Date.now() / 1000) + 60;
  const session = await acceptIdentity(pool, a, identity, 'editor', exp);
  const read = async () =>
    (
      await pool.query('SELECT * FROM atlas_sessions WHERE token_hash=$1', [
        tokenHash(session.token),
      ])
    ).rows[0];
  expect((await read()).rights_valid_until.getTime()).toBe(exp * 1000);
  expect(
    Math.abs(session.expires.getTime() - Date.now() - 8 * 3600_000),
  ).toBeLessThan(2000);
  const renew = await attempt(pool, session.token);
  await acceptIdentity(
    pool,
    renew,
    identity,
    'reader',
    future(),
    session.token,
  );
  expect((await read()).rights_valid_until.getTime()).toBe(
    renew.started_at.getTime() + 300_000,
  );
  expect((await read()).expires_at).toEqual(session.expires);
  await pool.query(
    "UPDATE atlas_sessions SET expires_at=now()+interval '30 seconds' WHERE token_hash=$1",
    [tokenHash(session.token)],
  );
  await acceptIdentity(
    pool,
    await attempt(pool, session.token),
    identity,
    'reader',
    future(),
    session.token,
  );
  const row = await read();
  expect(row.rights_valid_until).toEqual(row.expires_at);
  await pool.query(
    'UPDATE atlas_sessions SET rights_valid_until=now() WHERE token_hash=$1',
    [tokenHash(session.token)],
  );
  expect(await readSession(pool, session.token)).toBeUndefined();
  const late = await attempt(pool);
  late.started_at = new Date(late.started_at.getTime() - 300_000);
  await expect(
    acceptIdentity(pool, late, identity, 'editor', future()),
  ).rejects.toThrow();
});
test('later downgrade, revocation and logout win against pending grants', async () => {
  for (const decision of ['reader', 'revoke', 'logout']) {
    const { token } = await loginAs(pool);
    const older = await attempt(pool, token),
      newer = await attempt(pool, token);
    if (decision === 'reader')
      await acceptIdentity(pool, newer, identity, 'reader', future(), token);
    else if (decision === 'revoke') await rejectRefresh(pool, newer);
    else await revokeSession(pool, token);
    await expect(
      acceptIdentity(pool, older, identity, 'editor', future(), token),
    ).rejects.toThrow();
    await rejectRefresh(pool, older);
    expect((await readSession(pool, token))?.access_level).toBe(
      decision === 'reader' ? 'reader' : undefined,
    );
  }
});
test('refresh cannot attach a changed issuer or subject', async () => {
  for (const other of [
    { ...identity, issuer: 'other' },
    { ...identity, subject: 'other' },
  ]) {
    const { token } = await loginAs(pool);
    const renewal = await attempt(pool, token);
    await expect(
      acceptIdentity(pool, renewal, other, 'editor', future(), token),
    ).rejects.toThrow();
    await rejectRefresh(pool, renewal);
    expect(await readSession(pool, token)).toBeUndefined();
  }
});

test('absolute expiry and failed refresh close access and remove pending attempts', async () => {
  const { token } = await loginAs(pool);
  const refresh = await attempt(pool, token);
  await pool.query(
    'UPDATE atlas_sessions SET expires_at=clock_timestamp() WHERE token_hash=$1',
    [tokenHash(token)],
  );
  expect(await readSession(pool, token)).toBeUndefined();
  await expect(
    acceptIdentity(pool, refresh, identity, 'editor', future(), token),
  ).rejects.toThrow();
  const live = await loginAs(pool);
  const failed = await attempt(pool, live.token);
  await rejectRefresh(pool, failed);
  expect(await readSession(pool, live.token)).toBeUndefined();
  await expect(attempt(pool, live.token)).rejects.toThrow('SESSION_CHANGED');
});
