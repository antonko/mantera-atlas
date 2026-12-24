import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createEntity,
  getEntity,
  getEntityHistory,
  operateEntity,
} from '@/server/domain/catalog';

test('migrations create the catalog and preserve data on repeat', async () => {
  const pool = createPool('TEST_DATABASE_URL');
  try {
    await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool);
    const team = await createEntity(
      pool,
      'Team',
      { name: 'Проверка начальной схемы' },
      { origin: 'import' },
    );

    await applyMigrations(pool);
    expect(await getEntity(pool, 'Team', team.id)).toEqual(team);
    expect((await getEntityHistory(pool, 'Team', team.id)).items).toMatchObject(
      [{ action: 'create', origin: 'import', after: team }],
    );
    const { rows } = await pool.query(
      'SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations',
    );
    const journal = JSON.parse(
      await readFile('src/server/db/migrations/meta/_journal.json', 'utf8'),
    ) as { entries: unknown[] };
    expect(journal.entries).toHaveLength(2);
    expect(rows).toEqual([{ count: 2 }]);
    for (const [origin, kind] of [
      ['web', 'anonymous'],
      ['mcp', 'agent'],
      ['chat', 'user'],
    ]) {
      await expect(
        pool.query('UPDATE audit_events SET origin=$1, actor_kind=$2', [
          origin,
          kind,
        ]),
      ).rejects.toMatchObject({ code: '23514', constraint: 'audit_author' });
    }
  } finally {
    await pool.end();
  }
});

test('Миграция переносит работающий сервис, зависимости, раскладку и сохраняет откат к прежнему снимку', async () => {
  const pool = createPool('TEST_DATABASE_URL');
  const folder = await mkdtemp(join(tmpdir(), 'atlas-baseline-'));
  try {
    await pool.query(
      'DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public',
    );
    const root = 'src/server/db/migrations';
    const journal = JSON.parse(
      await readFile(join(root, 'meta/_journal.json'), 'utf8'),
    );
    journal.entries = journal.entries.slice(0, 1);
    await mkdir(join(folder, 'meta'));
    await writeFile(
      join(folder, 'meta/_journal.json'),
      JSON.stringify(journal),
    );
    await writeFile(
      join(folder, '0000_baseline.sql'),
      await readFile(join(root, '0000_baseline.sql')),
    );
    await applyMigrations(pool, folder);
    const {
      rows: [api, worker],
    } = await pool.query(
      `INSERT INTO services(name,slug,web_exposure) VALUES('API','api','public'),('Worker','worker','internal') RETURNING *`,
    );
    await pool.query(
      'INSERT INTO service_dependencies(service_id,depends_on_service_id) VALUES($1,$2)',
      [api.id, worker.id],
    );
    await pool.query(
      "INSERT INTO diagrams(object_id,viewport) VALUES($1,'{}')",
      [api.id],
    );
    const snapshot = {
      ...api,
      dependencies: [{ depends_on_service_id: worker.id }],
    };
    await pool.query(
      `INSERT INTO audit_events(transaction_id,object_type,object_id,action,origin,actor_kind,revision,changed_fields,after) VALUES(gen_random_uuid(),'Service',$1,'create','import','system',1,ARRAY['name'],$2)`,
      [api.id, snapshot],
    );
    await applyMigrations(pool);
    expect(await getEntity(pool, 'Service', api.id)).toMatchObject({
      environment: 'production',
      web_exposure: 'public',
      dependencies: [{ depends_on_service_id: worker.id }],
    });
    expect(
      (
        await pool.query(
          'SELECT environment FROM diagrams WHERE object_id=$1',
          [api.id],
        )
      ).rows[0].environment,
    ).toBe('production');
    expect(
      await operateEntity(
        pool,
        'Service',
        api.id,
        'revert',
        { expected_revision: 1, target_revision: 1 },
        { origin: 'import' },
      ),
    ).toMatchObject({
      environment: 'production',
      revision: 2,
      dependencies: [{ depends_on_service_id: worker.id }],
    });
  } finally {
    await pool.end();
    await rm(folder, { recursive: true, force: true });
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
  try {
    execFileSync(process.execPath, ['dist/db-cli.cjs', 'seed'], {
      env: { ...process.env, DATABASE_URL: '', TEST_DATABASE_URL: '' },
      stdio: 'pipe',
    });
    expect.unreachable();
  } catch (error) {
    const stderr = Buffer.isBuffer((error as { stderr?: unknown }).stderr)
      ? (error as { stderr: Buffer }).stderr.toString()
      : '';
    expect(stderr).toContain('DB_COMMAND_FAILED');
    expect(stderr).toContain('DATABASE_URL_INVALID');
    expect(stderr).not.toMatch(/postgres(?:ql)?:\/\//);
  }
});
