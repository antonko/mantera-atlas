import { Pool } from 'pg';
import { expect, test } from 'vitest';
import { assertTestDatabase } from '../src/server/db/safety';
import { databaseConfig } from '../src/server/env';

const env = () => ({ ...process.env });

test('guard confirms real test identity', async () => {
  expect((await assertTestDatabase()).name).toBe('atlas_test');
});

test('no fallback or unknown purpose is accepted', async () => {
  await expect(
    assertTestDatabase({ ...env(), TEST_DATABASE_URL: '' }),
  ).rejects.toThrow();
  await expect(
    assertTestDatabase({ ...env(), APP_ENV: 'production' }),
  ).rejects.toThrow();
  await expect(
    assertTestDatabase({ ...env(), APP_ENV: 'unknown' }),
  ).rejects.toThrow();
  await expect(
    assertTestDatabase({
      ...env(),
      TEST_DATABASE_URL: process.env.DATABASE_URL,
    }),
  ).rejects.toThrow();
});

test('alias of primary is rejected and primary remains unchanged', async () => {
  const primary = new Pool(databaseConfig('DATABASE_URL'));
  try {
    const before = await primary.query(
      "SELECT tablename FROM pg_tables WHERE schemaname IN ('public','drizzle') ORDER BY tablename",
    );
    const alias = new URL(process.env.DATABASE_URL ?? '');
    alias.hostname = '127.0.0.1';
    await expect(
      assertTestDatabase({ ...env(), TEST_DATABASE_URL: alias.toString() }),
    ).rejects.toThrow();
    expect(
      (
        await primary.query(
          "SELECT tablename FROM pg_tables WHERE schemaname IN ('public','drizzle') ORDER BY tablename",
        )
      ).rows,
    ).toEqual(before.rows);
  } finally {
    await primary.end();
  }
});

test('wrong role cannot connect to primary or masquerade as the test owner', async () => {
  const wrong = new URL(process.env.TEST_DATABASE_URL ?? '');
  wrong.pathname = '/atlas_dev';
  const pool = new Pool({
    connectionString: wrong.toString(),
    connectionTimeoutMillis: 1200,
  });
  try {
    await expect(pool.query('SELECT 1')).rejects.toThrow();
  } finally {
    await pool.end();
  }
  const app = new URL(process.env.DATABASE_URL ?? '');
  app.pathname = '/atlas_test';
  await expect(
    assertTestDatabase({ ...env(), TEST_DATABASE_URL: app.toString() }),
  ).rejects.toThrow();
});

test('unavailable primary does not authorize test DDL', async () => {
  const down = new URL(process.env.DATABASE_URL ?? '');
  down.port = '1';
  await expect(
    assertTestDatabase({ ...env(), DATABASE_URL: down.toString() }),
  ).rejects.toThrow();
});

test('reset rejects missing confirmation and production before invoking Docker', async () => {
  const { execFileSync } = await import('node:child_process');
  for (const overrides of [
    { RESET_DATABASE: 'atlas_dev' },
    { APP_ENV: 'production', RESET_DATABASE: 'atlas_test' },
  ]) {
    expect(() =>
      execFileSync(process.execPath, ['dist/db-reset.cjs'], {
        env: { ...process.env, ...overrides },
        stdio: 'pipe',
      }),
    ).toThrow();
  }
});
