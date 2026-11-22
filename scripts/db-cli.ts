import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { formatErrorLog } from '@/server/log-error';
import { seed } from '@/server/seed';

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
main().catch((error: unknown) => {
  console.error(
    formatErrorLog(
      'DB_COMMAND_FAILED',
      error,
      process.argv[2] === 'seed' ? 'seed' : 'migrate',
    ),
  );

  process.exitCode = 1;
});
