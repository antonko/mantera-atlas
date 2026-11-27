import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DELETE, GET, POST } from '@/app/api/mcp/route';
import { generateMcpKey } from '@/app/settings/mcp/actions';
import { readSession, revokeSession, tokenHash } from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { getMcpKey, issueMcpKey } from '@/server/domain/mcp-keys';
import { loginAs, setTestCookie } from './auth-fixtures';

const pool = createPool('TEST_DATABASE_URL');
const primaryDatabaseUrl = process.env.DATABASE_URL;
beforeEach(async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await applyMigrations(pool);
  await pool.query('DELETE FROM atlas_mcp_keys');
  setTestCookie();
});
afterEach(() => {
  process.env.DATABASE_URL = primaryDatabaseUrl;
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
});

test('reader and editor get their own non-expiring key, only its digest is stored', async () => {
  for (const level of ['reader', 'editor'] as const) {
    const session = await loginAs(pool, level, {
      issuer: 'keys',
      subject: level,
      name: level,
    });
    const user = await readSession(pool, session.token);
    if (!user) throw new Error('TEST_USER_MISSING');
    expect(await getMcpKey(pool, user.id)).toBeNull();
    const result = await generateMcpKey(null);
    if (!result.ok) throw new Error('TEST_ISSUE_FAILED');
    expect(result.value.token).toMatch(/^atlas_mcp_[\w-]{43}$/);
    const stored = (
      await pool.query('SELECT * FROM atlas_mcp_keys WHERE user_id=$1', [
        user.id,
      ])
    ).rows[0];
    expect(stored.token_hash).toBe(tokenHash(result.value.token));
    expect(JSON.stringify(stored)).not.toContain(result.value.token);
    expect(stored).not.toHaveProperty('expires_at');
    const metadata = await getMcpKey(pool, user.id);
    expect(metadata).toEqual(result.value.key);
    expect(Object.keys(metadata ?? {}).sort()).toEqual(['created_at', 'id']);
    await revokeSession(pool, session.token);
    expect(await getMcpKey(pool, user.id)).toEqual(metadata);
    for (const handler of [GET, POST, DELETE]) {
      const response = handler(
        new Request('http://atlas/api/mcp', {
          headers: { authorization: `Bearer ${result.value.token}` },
        }),
      );
      expect(response.status).toBe(403);
      expect(response.headers.get('cache-control')).toContain('no-store');
    }
  }
  const rows = (await pool.query('SELECT * FROM atlas_mcp_keys')).rows;
  expect(rows).toHaveLength(2);
  expect(rows[0].token_hash).not.toBe(rows[1].token_hash);
});

test('replacement and concurrent first issue use the expected version without overwriting another user', async () => {
  const a = await loginAs(pool, 'reader', {
    issuer: 'keys',
    subject: 'a',
    name: 'A',
  });
  const b = await loginAs(pool, 'editor', {
    issuer: 'keys',
    subject: 'b',
    name: 'B',
  });
  const userA = await readSession(pool, a.token);
  const userB = await readSession(pool, b.token);
  if (!userA || !userB) throw new Error('TEST_USER_MISSING');
  const attempts = await Promise.allSettled([
    issueMcpKey(pool, userA.id, null),
    issueMcpKey(pool, userA.id, null),
  ]);
  expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(attempts.filter((r) => r.status === 'rejected')).toMatchObject([
    { reason: { status: 409 } },
  ]);
  const first = await getMcpKey(pool, userA.id);
  if (!first) throw new Error('TEST_KEY_MISSING');
  const ownB = await issueMcpKey(pool, userB.id, null);
  await expect(issueMcpKey(pool, userB.id, first.id)).rejects.toMatchObject({
    status: 409,
  });
  expect(await getMcpKey(pool, userB.id)).toEqual(ownB.key);
  const replacements = await Promise.allSettled([
    issueMcpKey(pool, userA.id, first.id),
    issueMcpKey(pool, userA.id, first.id),
  ]);
  expect(replacements.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(replacements.filter((r) => r.status === 'rejected')).toMatchObject([
    { reason: { status: 409 } },
  ]);
  expect((await getMcpKey(pool, userA.id))?.id).not.toBe(first.id);
});

test('action rejects guest, expired and revoked sessions and malformed versions without changes', async () => {
  expect(await generateMcpKey(null)).toMatchObject({ ok: false, status: 401 });
  const { token } = await loginAs(pool, 'reader');
  expect(await generateMcpKey('bad-id')).toMatchObject({
    ok: false,
    status: 400,
  });
  expect(await generateMcpKey({ user_id: crypto.randomUUID() })).toMatchObject({
    ok: false,
    status: 400,
  });
  await pool.query(
    'UPDATE atlas_sessions SET rights_valid_until=now() WHERE token_hash=$1',
    [tokenHash(token)],
  );
  expect(await generateMcpKey(null)).toMatchObject({ ok: false, status: 401 });
  const live = await loginAs(pool);
  await revokeSession(pool, live.token);
  expect(await generateMcpKey(null)).toMatchObject({ ok: false, status: 401 });
  expect((await pool.query('SELECT * FROM atlas_mcp_keys')).rows).toHaveLength(
    0,
  );
});

test('failed replacement preserves the previous key and hides database error details', async () => {
  const { token } = await loginAs(pool);
  const user = await readSession(pool, token);
  if (!user) throw new Error('TEST_USER_MISSING');
  const first = await issueMcpKey(pool, user.id, null);
  const before = (
    await pool.query('SELECT * FROM atlas_mcp_keys WHERE user_id=$1', [user.id])
  ).rows[0];
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await pool.query(`CREATE FUNCTION reject_mcp_key_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'secret-control-value'; END $$;
    CREATE TRIGGER reject_mcp_key_test BEFORE UPDATE ON atlas_mcp_keys FOR EACH ROW EXECUTE FUNCTION reject_mcp_key_test()`);
  try {
    const failure = await generateMcpKey(first.key.id);
    expect(failure).toMatchObject({ ok: false, status: 503 });
    expect(JSON.stringify(failure)).not.toContain('secret-control-value');
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      'secret-control-value',
    );
    expect(
      (
        await pool.query('SELECT * FROM atlas_mcp_keys WHERE user_id=$1', [
          user.id,
        ])
      ).rows[0],
    ).toEqual(before);
  } finally {
    await pool.query(
      'DROP TRIGGER reject_mcp_key_test ON atlas_mcp_keys; DROP FUNCTION reject_mcp_key_test()',
    );
    log.mockRestore();
  }
});
