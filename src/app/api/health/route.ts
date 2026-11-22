import { Client } from 'pg';
import { databaseConfig } from '@/server/env';
import { logError } from '@/server/log-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  let client: Client | undefined;
  try {
    client = new Client(databaseConfig('DATABASE_URL'));
    await client.connect();
    await client.query('SELECT 1');
    return Response.json(
      { status: 'ok', database: 'up' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    logError('DB_UNAVAILABLE', error, 'health');
    return Response.json(
      { status: 'unavailable', database: 'down' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  } finally {
    await client
      ?.end()
      .catch((error) => logError('DB_CLOSE_FAILED', error, 'health'));
  }
}
