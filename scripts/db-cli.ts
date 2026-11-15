import { createPool } from '../src/server/db/client';
import { applyMigrations } from '../src/server/db/migrate';
import { seed } from '../src/server/seed';

async function main() {
  if (!['seed', 'migrate'].includes(process.argv[2]))
    throw new Error('COMMAND_INVALID');
  const pool = createPool();
  try {
    if (process.argv[2] === 'seed') await seed(pool);
    else {
      await applyMigrations(pool);
      console.log('Миграции применены');
    }
  } finally {
    await pool.end();
  }
}
main().catch(() => {
  console.error('DB_COMMAND_FAILED: проверьте настройки и доступность базы');
  process.exitCode = 1;
});
