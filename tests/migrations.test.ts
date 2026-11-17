import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';

test('migrations are idempotent and create the cloud account schema', async () => {
  const pool = createPool('TEST_DATABASE_URL');
  try {
    await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool);
    await applyMigrations(pool);
    expect(
      (
        await pool.query(
          'SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations',
        )
      ).rows[0].count,
    ).toBe(1);
    expect(
      (
        await pool.query(
          "SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='tags' AND table_name IN ('cloud_accounts','teams','hosts','catalog_objects')",
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await pool.query(
          "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
        )
      ).rows,
    ).toEqual(
      expect.arrayContaining([
        { tablename: 'cloud_accounts' },
        { tablename: 'teams' },
        { tablename: 'hosts' },
        { tablename: 'external_bindings' },
        { tablename: 'audit_events' },
      ]),
    );
  } finally {
    await pool.end();
  }
});

test('failed migration rolls back DDL and is not recorded', async () => {
  const pool = createPool('TEST_DATABASE_URL');
  const folder = await mkdtemp(join(tmpdir(), 'atlas-migration-'));
  try {
    await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await mkdir(join(folder, 'meta'));
    await writeFile(
      join(folder, 'meta/_journal.json'),
      JSON.stringify({
        version: '7',
        dialect: 'postgresql',
        entries: [
          {
            idx: 0,
            version: '7',
            when: Date.now(),
            tag: '0000_failure',
            breakpoints: true,
          },
        ],
      }),
    );
    await writeFile(
      join(folder, '0000_failure.sql'),
      'CREATE TABLE public.rollback_probe (id int);\n--> statement-breakpoint\nSELECT 1/0;',
    );
    await expect(applyMigrations(pool, folder)).rejects.toThrow();
    expect(
      (
        await pool.query(
          "SELECT to_regclass('public.rollback_probe') AS table_name",
        )
      ).rows[0].table_name,
    ).toBeNull();
    expect(
      (
        await pool.query(
          'SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations',
        )
      ).rows[0].count,
    ).toBe(0);
  } finally {
    await applyMigrations(pool);
    await pool.end();
    await rm(folder, { recursive: true, force: true });
  }
});

test('seed requires a database configuration', () => {
  expect(() =>
    execFileSync(process.execPath, ['dist/db-cli.cjs', 'seed'], {
      env: { ...process.env, DATABASE_URL: '', TEST_DATABASE_URL: '' },
      stdio: 'pipe',
    }),
  ).toThrow();
});
