import { Client } from 'pg';
import { databaseConfig } from '../../../server/env';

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
  } catch {
    console.error('DB_UNAVAILABLE');
    return Response.json(
      { status: 'unavailable', database: 'down' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  } finally {
    await client?.end().catch(() => console.error('DB_CLOSE_FAILED'));
  }
}
