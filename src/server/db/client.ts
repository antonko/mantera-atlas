import { Pool } from 'pg';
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
