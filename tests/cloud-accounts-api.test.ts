import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import { GET as changes } from '@/app/api/v1/changes/route';
import { POST as archive } from '@/app/api/v1/cloud-accounts/[id]/archive/route';
import { GET as history } from '@/app/api/v1/cloud-accounts/[id]/history/route';
import { POST as restore } from '@/app/api/v1/cloud-accounts/[id]/restore/route';
import { POST as revert } from '@/app/api/v1/cloud-accounts/[id]/revert/route';
import {
  GET as get,
  PUT as update,
} from '@/app/api/v1/cloud-accounts/[id]/route';
import { POST as create, GET as list } from '@/app/api/v1/cloud-accounts/route';
import { GET as openapi } from '@/app/api/v1/openapi/route';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { getCloudAccount } from '@/server/domain/cloud-accounts';

const original = process.env.DATABASE_URL;
afterEach(() => {
  process.env.DATABASE_URL = original;
});
const pool = createPool('TEST_DATABASE_URL');
beforeEach(async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await applyMigrations(pool);
  await pool.query(
    'TRUNCATE cloud_accounts,external_bindings,audit_events RESTART IDENTITY',
  );
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
  process.env.DATABASE_URL = original;
});
const req = (
  method: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  new Request('http://atlas/api/v1/cloud-accounts', {
    method,
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...headers },
  });
const read = (url = 'http://atlas/api/v1/cloud-accounts') => new Request(url);

test('REST CRUD, ETag, archive, restore, revert and history reach the same domain', async () => {
  const created = await create(
    req('POST', { name: 'API Account', provider: 'timeweb' }),
  );
  expect(created.status).toBe(201);
  expect(created.headers.get('ETag')).toBe('"1"');
  expect(created.headers.get('cache-control')).toBe('no-store');
  const account = await created.json();
  const context = { params: Promise.resolve({ id: account.id }) };
  expect(created.headers.get('Location')).toBe(
    `/api/v1/cloud-accounts/${account.id}`,
  );
  expect(await (await get(read(), context)).json()).toEqual(
    await getCloudAccount(pool, account.id),
  );
  expect((await (await list(read())).json()).total).toBe(1);
  const changed = await update(
    req('PUT', { name: 'Changed', provider: 'other' }, { 'If-Match': '"1"' }),
    context,
  );
  expect(changed.status).toBe(200);
  expect(changed.headers.get('ETag')).toBe('"2"');
  expect(
    (
      await update(
        req('PUT', { name: 'Lost', provider: 'other', expected_revision: 1 }),
        context,
      )
    ).status,
  ).toBe(409);
  expect(
    (await update(req('PUT', { name: 'Missing', provider: 'other' }), context))
      .status,
  ).toBe(428);
  expect(
    (
      await update(
        req(
          'PUT',
          { name: 'Mismatch', provider: 'other', expected_revision: 2 },
          { 'If-Match': '"3"' },
        ),
        context,
      )
    ).status,
  ).toBe(400);
  expect(
    (await archive(req('POST', { expected_revision: 2 }), context)).status,
  ).toBe(200);
  expect((await (await list(read())).json()).items[0]).toMatchObject({
    id: account.id,
    archived_at: expect.any(String),
  });
  expect(
    (await restore(req('POST', { expected_revision: 3 }), context)).status,
  ).toBe(200);
  expect(
    (
      await revert(
        req('POST', { expected_revision: 4, target_revision: 1 }),
        context,
      )
    ).status,
  ).toBe(200);
  const events = (
    await (
      await history(
        read('http://atlas/api/v1/cloud-accounts/x/history'),
        context,
      )
    ).json()
  ).items;
  expect(events).toHaveLength(5);
  expect(
    events.every((event: { origin: string }) => event.origin === 'api'),
  ).toBe(true);
  expect(
    (
      await (
        await changes(read('http://atlas/api/v1/changes?action=revert'))
      ).json()
    ).items,
  ).toHaveLength(1);
});

test('REST errors redact invalid payloads and reject schema violations consistently', async () => {
  expect(
    (
      await create(
        new Request('http://atlas/api/v1/cloud-accounts', {
          method: 'POST',
          body: '{',
        }),
      )
    ).status,
  ).toBe(400);
  for (const body of [
    { name: 'Bad', provider: 'aws' },
    { name: 'Bad', provider: 'other', actor_kind: 'system' },
    {
      name: 'Bad',
      provider: 'other',
      links: [{ title: 'x', url: 'https://secret:password@example.com' }],
    },
  ]) {
    const response = await create(req('POST', body));
    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).not.toContain('password');
  }
  expect(
    (await get(read(), { params: Promise.resolve({ id: 'invalid' }) })).status,
  ).toBe(400);
  expect(
    (await list(read('http://atlas/api/v1/cloud-accounts?page_size=10000')))
      .status,
  ).toBe(400);
  expect(
    (await list(read('http://atlas/api/v1/cloud-accounts?unknown=1'))).status,
  ).toBe(400);
  expect(
    (await list(read('http://atlas/api/v1/cloud-accounts?page=1&page=2')))
      .status,
  ).toBe(400);
});

test('REST list rejects removed filters and documents only pagination', async () => {
  for (const query of ['q=API', 'provider=timeweb', 'archived=all']) {
    expect(
      (await list(read(`http://atlas/api/v1/cloud-accounts?${query}`))).status,
    ).toBe(400);
  }
  const document = await openapi().json();
  expect(
    document.paths['/cloud-accounts'].get.parameters.map(
      (parameter: { name: string }) => parameter.name,
    ),
  ).toEqual(['page', 'page_size']);
  expect(Object.keys(document.components.schemas.ListQuery.properties)).toEqual(
    ['page', 'page_size'],
  );
});

test('REST rejects cursors outside PostgreSQL bigint range', async () => {
  expect(
    (
      await changes(
        read('http://atlas/api/v1/changes?cursor=9999999999999999999'),
      )
    ).status,
  ).toBe(400);
});

test('OpenAPI exposes all paths and schemas generated from Zod', async () => {
  const document = await openapi().json();
  expect(document.openapi).toBe('3.1.0');
  expect(
    document.components.schemas.CreateAccount.properties.provider.enum,
  ).toContain('yandex-cloud');
  expect(document.components.schemas.CreateAccount.additionalProperties).toBe(
    false,
  );
  expect(Object.keys(document.paths)).toHaveLength(8);
  expect(document.components.schemas.UpdateAccount.required).not.toContain(
    'expected_revision',
  );
  expect(
    document.paths['/cloud-accounts/{id}'].put.responses['409'],
  ).toBeDefined();
});
