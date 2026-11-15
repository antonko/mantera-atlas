import { Pool } from 'pg';
import { databaseConfig } from '../env';

export function createPool(
  name: 'DATABASE_URL' | 'TEST_DATABASE_URL' = 'DATABASE_URL',
) {
  const pool = new Pool(databaseConfig(name));
  pool.on('error', () => console.error('DB_POOL_UNAVAILABLE'));
  return pool;
}

let applicationPool: Pool | undefined;
export function getDatabasePool() {
  applicationPool ??= createPool();
  return applicationPool;
}
