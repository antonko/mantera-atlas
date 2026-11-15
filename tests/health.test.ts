import { afterEach, expect, test } from 'vitest';
import { GET } from '../src/app/api/health/route';

const original = process.env.DATABASE_URL;
afterEach(() => {
  process.env.DATABASE_URL = original;
});

test('health checks PostgreSQL and returns the public contract', async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('content-type')).toContain('application/json');
  expect(await response.json()).toEqual({ status: 'ok', database: 'up' });
});

test('connection failure returns 503 and recovers without restarting', async () => {
  const unavailable = new URL(process.env.TEST_DATABASE_URL ?? '');
  unavailable.port = '1';
  process.env.DATABASE_URL = unavailable.toString();
  const started = Date.now();
  const response = await GET();
  expect(response.status).toBe(503);
  expect(Date.now() - started).toBeLessThan(3000);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toEqual({
    status: 'unavailable',
    database: 'down',
  });
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  expect((await GET()).status).toBe(200);
});

test('missing configuration returns a redacted failure', async () => {
  delete process.env.DATABASE_URL;
  const response = await GET();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({
    status: 'unavailable',
    database: 'down',
  });
});
