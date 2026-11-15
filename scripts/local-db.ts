import { execFileSync } from 'node:child_process';
import { assertTestDatabase } from '../src/server/db/safety';
import { databaseConfig } from '../src/server/env';

export function localSql(sql: string, database = 'postgres') {
  return execFileSync(
    'docker',
    [
      'compose',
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
      sql,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
}

export async function verifyResetTarget() {
  if (
    process.env.APP_ENV !== 'test' ||
    process.env.RESET_DATABASE !== 'atlas_test'
  )
    throw new Error('RESET_CONFIRMATION_REQUIRED');
  const url = new URL(
    databaseConfig('TEST_DATABASE_URL').connectionString ?? '',
  );
  if (!['localhost', '127.0.0.1', '[::1]', 'db'].includes(url.hostname))
    throw new Error('RESET_LOCAL_ONLY');
  const target = await assertTestDatabase();
  // Verify the connection is the actual Compose cluster before using its administrator.
  const local = localSql(
    "SELECT d.oid::int || '|' || pg_postmaster_start_time()::text FROM pg_database d WHERE datname='atlas_test'",
  );
  if (local !== `${target.oid}|${target.started}`)
    throw new Error('RESET_CLUSTER_MISMATCH');
}
