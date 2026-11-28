import { Pool, type PoolClient } from 'pg';
import { logError } from '@/server/log-error';
import { databaseConfig } from '../env';

export function createPool(
  name: 'DATABASE_URL' | 'TEST_DATABASE_URL' = 'DATABASE_URL',
) {
  const pool = new Pool(databaseConfig(name));
  pool.on('error', (error) => logError('DB_POOL_UNAVAILABLE', error));
  return pool;
}

let applicationPool: Pool | undefined;
export function getDatabasePool() {
  applicationPool ??= createPool();
  return applicationPool;
}

export async function inTransaction<T>(
  pool: Pool,
  run: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
