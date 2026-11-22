import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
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
function errorText(error: unknown): string {
  if (error instanceof AggregateError)
    return error.errors.map(errorText).filter(Boolean).join(': ');
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause == null ? '' : errorText(error.cause);
  return cause && !error.message.includes(cause)
    ? `${error.message}: ${cause}`
    : error.message;
}

function publicFailure(error: unknown): string {
  let text = errorText(error).replace(/postgres(?:ql)?:\/\/\S+/gi, '[dsn]');
  for (const secret of [
    process.env.DATABASE_URL,
    process.env.TEST_DATABASE_URL,
    process.env.POSTGRES_PASSWORD,
    process.env.ATLAS_APP_PASSWORD,
    process.env.ATLAS_TEST_PASSWORD,
  ]) {
    if (secret && secret.length >= 8)
      text = text.replaceAll(secret, '[redacted]');
  }
  return text || 'неизвестная ошибка';
}

main().catch((error: unknown) => {
  console.error(`DB_COMMAND_FAILED: ${publicFailure(error)}`);
  process.exitCode = 1;
});
