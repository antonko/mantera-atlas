import { Pool } from 'pg';
import { applyMigrations } from '../src/server/db/migrate';
import { databaseConfig } from '../src/server/env';
import { seed } from '../src/server/seed';
import { localSql, verifyResetTarget } from './local-db';

async function reset() {
  await verifyResetTarget();
  localSql('DROP DATABASE atlas_test WITH (FORCE)');
  localSql('CREATE DATABASE atlas_test OWNER atlas_test_owner');
  localSql('REVOKE CONNECT ON DATABASE atlas_test FROM PUBLIC');
  localSql('GRANT CONNECT ON DATABASE atlas_test TO atlas_test_owner');
  const pool = new Pool(databaseConfig('TEST_DATABASE_URL'));
  try {
    await applyMigrations(pool);
    await seed(pool);
  } finally {
    await pool.end();
  }
  console.log('Выделенная atlas_test пересоздана');
}
reset().catch(() => {
  console.error(
    'RESET_REJECTED_OR_FAILED: только явно выделенная локальная atlas_test',
  );
  process.exitCode = 1;
});
