import type { PoolConfig } from 'pg';

export type Environment = Record<string, string | undefined>;

export function databaseConfig(
  name: 'DATABASE_URL' | 'TEST_DATABASE_URL',
  env: Environment = process.env,
): PoolConfig {
  if (!['development', 'test', 'production'].includes(env.APP_ENV ?? '')) {
    throw new Error('APP_ENV_INVALID');
  }
  try {
    const url = new URL(env[name] ?? '');
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      !url.username ||
      url.pathname.length < 2
    ) {
      throw new Error();
    }
    if (env.DB_HOST_OVERRIDE) {
      if (env.DB_HOST_OVERRIDE !== 'db' || env.APP_ENV === 'production')
        throw new Error();
      url.hostname = 'db';
    }
    return {
      connectionString: url.toString(),
      connectionTimeoutMillis: 1200,
      query_timeout: 1200,
      statement_timeout: 1200,
      max: 4,
    };
  } catch {
    throw new Error(`${name}_INVALID`);
  }
}
