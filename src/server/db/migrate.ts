import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Pool } from 'pg';

export async function applyMigrations(
  pool: Pool,
  folder = resolve('src/server/db/migrations'),
) {
  await migrate(drizzle(pool), { migrationsFolder: folder });
}
