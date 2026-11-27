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
    expect(rows).toEqual([{ count: journal.entries.length }]);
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

test('0008 preserves legacy history and binds verified authors', async () => {
  const pool = createPool('TEST_DATABASE_URL');
  const folder = await mkdtemp(join(tmpdir(), 'atlas-0007-'));
  const source = 'src/server/db/migrations';
  try {
    await pool.query(
      'DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public',
    );
    await mkdir(join(folder, 'meta'));
    const journal = JSON.parse(
      await readFile(join(source, 'meta/_journal.json'), 'utf8'),
    );
    journal.entries = journal.entries.filter(
      (entry: { idx: number }) => entry.idx <= 7,
    );
    await writeFile(
      join(folder, 'meta/_journal.json'),
      JSON.stringify(journal),
    );
    for (const { tag } of journal.entries) {
      await writeFile(
        join(folder, tag + '.sql'),
        await readFile(join(source, tag + '.sql')),
      );
    }
    await applyMigrations(pool, folder);
    await pool.query(`INSERT INTO audit_events(transaction_id,object_type,object_id,action,origin,actor_kind,actor_label,revision,changed_fields,after)
      SELECT gen_random_uuid(),'Team',gen_random_uuid(),'create',origin,kind,kind,1,ARRAY['name'],jsonb_build_object('name',kind)
      FROM (VALUES ('web','anonymous'),('mcp','agent'),('import','system')) a(origin,kind)`);
    const before = (await pool.query('SELECT * FROM audit_events ORDER BY seq'))
      .rows;
    await applyMigrations(pool);
    expect(
      (await pool.query('SELECT * FROM audit_events ORDER BY seq')).rows,
    ).toEqual(before.map((row) => ({ ...row, actor_user_id: null })));
    const {
      rows: [user],
    } = await pool.query(
      "INSERT INTO atlas_users(issuer,subject,display_name) VALUES ('idp','user','User') RETURNING id",
    );
    await expect(
      pool.query(
        "INSERT INTO atlas_sessions(token_hash,user_id,access_level,rights_valid_until,expires_at) VALUES ('hash',$1,'admin',now(),now())",
        [user.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query("UPDATE audit_events SET actor_kind='user'"),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query('UPDATE audit_events SET actor_user_id=$1', [user.id]),
    ).rejects.toMatchObject({ code: '23514' });
    await pool.query(
      "UPDATE audit_events SET actor_kind='user', actor_user_id=$1 WHERE origin='web'",
      [user.id],
    );
    await expect(
      pool.query('DELETE FROM atlas_users WHERE id=$1', [user.id]),
    ).rejects.toMatchObject({ code: '23503' });
  } finally {
    await applyMigrations(pool);
    await pool.end();
    await rm(folder, { recursive: true, force: true });
  }
});
