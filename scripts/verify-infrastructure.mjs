import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const compose = (...args) =>
  execFileSync('docker', ['compose', ...args], {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
const sql = (database, command) =>
  compose(
    'exec',
    '-T',
    'db',
    'psql',
    '-XAt',
    '-U',
    'atlas_admin',
    '-d',
    database,
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    command,
  ).trim();
const schema = () =>
  sql(
    'atlas_dev',
    "SELECT schemaname||'.'||tablename FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1",
  );
const dir = await mkdtemp(join(tmpdir(), 'atlas-backup-'));
const dump = join(dir, 'test.dump');
const journal = JSON.parse(
  await readFile('src/server/db/migrations/meta/_journal.json', 'utf8'),
);
const primaryBefore = schema();
let probeCreated = false;
let restoreCreated = false;
try {
  // Reset is itself guarded, requires an isolated Compose test target and closes all own connections.
  execFileSync(process.execPath, ['dist/db-reset.cjs'], {
    env: { ...process.env, APP_ENV: 'test', RESET_DATABASE: 'atlas_test' },
    stdio: 'pipe',
  });
  assert.equal(
    sql('atlas_test', 'SELECT count(*) FROM drizzle.__drizzle_migrations'),
    String(journal.entries.length),
  );
  sql(
    'atlas_test',
    'CREATE TABLE public.backup_probe (id int PRIMARY KEY, value text NOT NULL)',
  );
  probeCreated = true;
  sql(
    'atlas_test',
    "INSERT INTO public.backup_probe VALUES (1,'проверка'),(2,'second row')",
  );
  const rows = sql(
    'atlas_test',
    'SELECT id,value FROM public.backup_probe ORDER BY id',
  );
  sql('postgres', 'CREATE DATABASE atlas_restore OWNER atlas_test_owner');
  restoreCreated = true;
  sql('postgres', 'REVOKE CONNECT ON DATABASE atlas_restore FROM PUBLIC');
  sql(
    'postgres',
    'GRANT CONNECT ON DATABASE atlas_restore TO atlas_test_owner',
  );
  execFileSync('sh', ['scripts/db-backup.sh', dump], { stdio: 'pipe' });
  assert.notEqual(
    spawnSync('sh', ['scripts/db-backup.sh', dump], { stdio: 'pipe' }).status,
    0,
  );
  execFileSync('sh', ['scripts/db-restore.sh', dump], { stdio: 'pipe' });
  assert.equal(
    sql(
      'atlas_restore',
      'SELECT id,value FROM public.backup_probe ORDER BY id',
    ),
    rows,
  );
  assert.notEqual(
    spawnSync('sh', ['scripts/db-restore.sh', dump], { stdio: 'pipe' }).status,
    0,
  );
  assert.equal(
    sql('atlas_test', 'SELECT id,value FROM public.backup_probe ORDER BY id'),
    rows,
  );
  for (let i = 0; i < 2; i++) {
    compose('restart', 'db');
    for (let attempt = 0; ; attempt++) {
      try {
        sql('atlas_test', 'SELECT 1');
        break;
      } catch {
        if (attempt === 29) throw new Error('DB_NOT_READY');
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    assert.equal(
      sql('atlas_test', 'SELECT id,value FROM public.backup_probe ORDER BY id'),
      rows,
    );
  }
  assert.equal(schema(), primaryBefore);
  console.log(
    'PASS: reset, backup/restore, rejected overwrite/nonempty restore, two restarts, primary unchanged',
  );
} finally {
  if (probeCreated) sql('atlas_test', 'DROP TABLE public.backup_probe');
  if (restoreCreated) sql('postgres', 'DROP DATABASE atlas_restore');
  await rm(dir, { recursive: true, force: true });
}
