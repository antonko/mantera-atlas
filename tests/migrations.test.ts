import { execFileSync } from 'node:child_process';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  findEntityByExternalKey,
  getEntityHistory,
  operateEntity,
  updateEntity,
} from '@/server/domain/catalog';

test('catalog migrations are idempotent and preserve legacy objects', async () => {
  const pool = createPool('TEST_DATABASE_URL');
  const journal = JSON.parse(
    await readFile('src/server/db/migrations/meta/_journal.json', 'utf8'),
  );
  try {
    await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    // Проверяем обновление существующей схемы со старой ролью, а не только пустую БД.
    const baseline = await mkdtemp(join(tmpdir(), 'atlas-baseline-'));
    try {
      await mkdir(join(baseline, 'meta'));
      await writeFile(
        join(baseline, 'meta/_journal.json'),
        JSON.stringify({ ...journal, entries: journal.entries.slice(0, 1) }),
      );
      await copyFile(
        'src/server/db/migrations/0000_baseline.sql',
        join(baseline, '0000_baseline.sql'),
      );
      await applyMigrations(pool, baseline);
    } finally {
      await rm(baseline, { recursive: true, force: true });
    }
    const owner = (
      await pool.query(
        "INSERT INTO teams (name,slug) VALUES ('Владелец','owner') RETURNING id",
      )
    ).rows[0].id;
    const retired = (
      await pool.query(
        "INSERT INTO teams (name,slug) VALUES ('Старая роль','old-role') RETURNING id",
      )
    ).rows[0].id;
    const account = (
      await pool.query(
        "INSERT INTO cloud_accounts (name,slug,provider,owner_team_id,operator_team_id,description) VALUES ('Облако','cloud','Новая площадка',$1,$2,'Сохранить описание') RETURNING *",
        [owner, retired],
      )
    ).rows[0];
    await pool.query(
      "INSERT INTO hosts (name,slug,cloud_account_id,operator_team_id) VALUES ('Сервер','host',$1,$2)",
      [account.id, retired],
    );
    const {
      rows: [binding],
    } = await pool.query(
      "INSERT INTO external_bindings (object_type,object_id,system,kind,scope,external_id,url) VALUES ('CloudAccount',$1,'other','cloud','scope/production',$2,'https://example.net/cloud') RETURNING id,system,kind,scope,external_id,url",
      [account.id, 'old/"key"'],
    );
    await pool.query(
      "INSERT INTO external_bindings (object_type,object_id,system,external_id) VALUES ('Team',$1,'gitlab','legacy-team')",
      [owner],
    );
    await pool.query(
      `INSERT INTO audit_events
      (transaction_id,object_type,object_id,action,origin,actor_kind,revision,changed_fields,"after",related_object_ids)
      VALUES (gen_random_uuid(),'CloudAccount',$1,'create','web','anonymous',1,ARRAY['name','owner_team_id','operator_team_id','external_bindings'],$2,$3)`,
      [
        account.id,
        JSON.stringify({ ...account, external_bindings: [binding] }),
        [owner, retired],
      ],
    );
    await applyMigrations(pool);
    await applyMigrations(pool);
    const saved = (
      await pool.query('SELECT * FROM cloud_accounts WHERE id=$1', [account.id])
    ).rows[0];
    expect(saved).not.toHaveProperty('operator_team_id');
    expect(saved).toMatchObject({
      owner_team_id: owner,
      provider: 'Новая площадка',
      description: 'Сохранить описание',
    });
    const event = (
      await pool.query('SELECT * FROM audit_events WHERE object_id=$1', [
        account.id,
      ])
    ).rows[0];
    expect(event.after).not.toHaveProperty('operator_team_id');
    expect(event.after.owner_team_id).toBe(owner);
    expect(event.changed_fields).toEqual([
      'name',
      'owner_team_id',
      'external_bindings',
    ]);
    expect(event.after.external_bindings).toEqual([binding]);
    expect(event.related_object_ids).toEqual([owner]);
    expect(
      (
        await pool.query(
          "SELECT * FROM graph_edges WHERE relation_type='operated_by'",
        )
      ).rows,
    ).toEqual([]);
    expect(
      (await pool.query('SELECT count(*)::int AS count FROM teams')).rows[0]
        .count,
    ).toBe(2);
    expect(
      (
        await pool.query(
          'SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations',
        )
      ).rows[0].count,
    ).toBe(journal.entries.length);
    expect(
      (
        await pool.query(
          "SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('tags','operator_team_id') AND table_name IN ('cloud_accounts','teams','hosts','catalog_objects')",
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
        { tablename: 'repositories' },
        { tablename: 'external_dependencies' },
        { tablename: 'data_resources' },
        { tablename: 'data_resource_hosts' },
        { tablename: 'data_resource_clusters' },
        { tablename: 'kubernetes_clusters' },
        { tablename: 'external_keys' },
        { tablename: 'audit_events' },
      ]),
    );
    expect(
      (
        await pool.query(
          "SELECT to_regclass('public.external_bindings') AS old_table",
        )
      ).rows[0].old_table,
    ).toBeNull();
    const key = `legacy:${JSON.stringify([binding.system, binding.kind, binding.scope, binding.external_id])}`;
    const externalKeys = [{ key, url: binding.url }];
    expect(await findEntityByExternalKey(pool, key)).toMatchObject({
      id: account.id,
      object_type: 'CloudAccount',
    });
    expect(
      await findEntityByExternalKey(
        pool,
        'legacy:["gitlab",null,null,"legacy-team"]',
      ),
    ).toMatchObject({ id: owner, object_type: 'Team' });
    expect(
      (await getEntityHistory(pool, 'CloudAccount', account.id)).items[0],
    ).toMatchObject({
      changed_fields: ['name', 'owner_team_id', 'external_keys'],
      after: { external_keys: externalKeys },
    });
    const context = { origin: 'web' as const };
    await updateEntity(
      pool,
      'CloudAccount',
      account.id,
      {
        name: account.name,
        provider: account.provider,
        external_keys: [],
        expected_revision: 1,
      },
      context,
    );
    expect(await findEntityByExternalKey(pool, key)).toBeNull();
    expect(
      await operateEntity(
        pool,
        'CloudAccount',
        account.id,
        'revert',
        {
          expected_revision: 2,
          target_revision: 1,
        },
        context,
      ),
    ).toMatchObject({ external_keys: externalKeys, owner_team_id: owner });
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
