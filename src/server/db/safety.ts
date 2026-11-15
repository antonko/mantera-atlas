import { Pool } from 'pg';
import { databaseConfig, type Environment } from '../env';

export async function assertTestDatabase(env: Environment = process.env) {
  if (env.APP_ENV !== 'test') throw new Error('TEST_ENV_REQUIRED');
  const config = databaseConfig('TEST_DATABASE_URL', env);
  if (
    decodeURIComponent(new URL(config.connectionString ?? '').pathname) !==
    '/atlas_test'
  )
    throw new Error('TEST_DATABASE_REQUIRED');
  const test = new Pool(config);
  const primary = new Pool(databaseConfig('DATABASE_URL', env));
  try {
    const target = await test.query<{
      name: string;
      owner: string;
      superuser: boolean;
      oid: number;
      started: string;
    }>(
      `SELECT current_database() AS name, current_user AS owner, r.rolsuper AS superuser,
       d.oid::int AS oid, pg_postmaster_start_time()::text AS started
       FROM pg_roles r JOIN pg_database d ON d.datname = current_database() WHERE r.rolname = current_user`,
    );
    const source = await primary.query<{ name: string }>(
      'SELECT current_database() AS name',
    );
    const row = target.rows[0];
    if (
      row?.name !== 'atlas_test' ||
      row.owner !== 'atlas_test_owner' ||
      row.superuser ||
      row.name === source.rows[0]?.name
    )
      throw new Error('TEST_DATABASE_UNSAFE');
    return row;
  } finally {
    await Promise.all([test.end(), primary.end()]);
  }
}
