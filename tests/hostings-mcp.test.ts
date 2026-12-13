import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import { DELETE, GET, POST } from '@/app/api/mcp/route';
import { saveEntity } from '@/app/catalog/actions';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { getHosting } from '@/server/domain/hostings';
import { browserToken, loginAs } from './auth-fixtures';
import { callTool, clearCatalog, confirmArchiveTool } from './catalog-fixtures';

const original = process.env.DATABASE_URL;
afterEach(() => {
  process.env.DATABASE_URL = original;
});
const pool = createPool('TEST_DATABASE_URL');
beforeEach(async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await applyMigrations(pool);
  await clearCatalog(pool);
  await loginAs(pool);
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
  process.env.DATABASE_URL = original;
});

type ToolData = {
  items?: {
    origin: string;
    actor_kind: string;
    actor_label: string | null;
    object_id?: string;
  }[];
  total?: number;
  error?: {
    code: string;
    current?: { name: string };
    existing?: { id: string };
  };
  id?: string;
  revision?: number;
  slug?: string;
};

const call = (name: string, args: unknown = {}, agent?: string) =>
  callTool<ToolData>(name, args, agent);

test('MCP repeats the hosting cycle and records the authenticated owner', async () => {
  const created = await call(
    'create_hosting',
    { name: 'MCP Account', hosting_kind: 'cloud-rental', provider: 'timeweb' },
    'demo-agent',
  );
  expect(created.ok).toBe(true);
  const account = created.data as { id: string; revision: number };
  expect(await getHosting(pool, account.id)).toMatchObject({
    name: 'MCP Account',
    hosting_kind: 'cloud-rental',
    provider: 'timeweb',
  });
  const listed = await call('list_hostings', {});
  expect(listed.ok).toBe(true);
  expect(listed.data).toMatchObject({ total: 1 });
  const updated = await call(
    'update_hosting',
    {
      id: account.id,
      name: 'Changed',
      hosting_kind: 'cloud-rental',
      provider: 'other',
      expected_revision: 1,
    },
    'demo-agent',
  );
  expect(updated.ok).toBe(true);
  const conflict = await call('update_hosting', {
    id: account.id,
    name: 'Lost',
    hosting_kind: 'cloud-rental',
    provider: 'other',
    expected_revision: 1,
  });
  expect(conflict.ok).toBe(false);
  expect(conflict.data).toMatchObject({
    error: { code: 'REVISION_CONFLICT', current: { name: 'Changed' } },
  });
  expect((await getHosting(pool, account.id)).name).toBe('Changed');
  expect(
    (
      await confirmArchiveTool<ToolData>('archive_hosting', {
        id: account.id,
        expected_revision: 2,
      })
    ).ok,
  ).toBe(true);
  expect(
    (
      await call('restore_hosting', {
        id: account.id,
        expected_revision: 3,
      })
    ).ok,
  ).toBe(true);
  expect(
    (
      await call('revert_hosting', {
        id: account.id,
        expected_revision: 4,
        target_revision: 1,
      })
    ).ok,
  ).toBe(true);
  const history = await call('list_hosting_history', { id: account.id });
  expect(history.ok).toBe(true);
  const events = history.data.items ?? [];
  expect(events).toHaveLength(5);
  expect(
    events.every(
      (event) => event.origin === 'mcp' && event.actor_kind === 'user',
    ),
  ).toBe(true);
  expect(events.at(-1)?.actor_label).toBe('Тестовый редактор');
  const journal = await call('list_changes', { action: 'revert' });
  expect(journal.ok).toBe(true);
  expect(journal.data.items ?? []).toHaveLength(1);
});

test('MCP rejects invalid input, duplicate slug and the removed audit origin', async () => {
  const blank = await call(
    'create_hosting',
    { name: 'Named', hosting_kind: 'cloud-rental', provider: 'other' },
    '   ',
  );
  expect(blank.ok).toBe(true);
  const created = blank.data as { id: string; slug: string };
  const history = await call('list_hosting_history', { id: created.id });
  expect(history.data.items ?? []).toMatchObject([
    { actor_label: 'Тестовый редактор', actor_kind: 'user', origin: 'mcp' },
  ]);
  const duplicate = await call('create_hosting', {
    name: 'Other',
    hosting_kind: 'cloud-rental',
    provider: 'other',
    slug: created.slug,
  });
  expect(duplicate.ok).toBe(false);
  expect(duplicate.data).toMatchObject({
    error: { code: 'SLUG_CONFLICT', existing: { id: created.id } },
  });
  expect(
    (
      await call(
        'create_hosting',
        { name: 'Long', hosting_kind: 'cloud-rental', provider: 'other' },
        'a'.repeat(201),
      )
    ).ok,
  ).toBe(true);
  for (const args of [
    { provider: 'timeweb' },
    { archived: 'all' },
    { page_size: 10000 },
    { unknown: 1 },
  ]) {
    expect((await call('list_hostings', args)).ok).toBe(false);
  }
  for (const args of [
    { name: 'Bad', provider: '   ' },
    {
      name: 'Bad',
      hosting_kind: 'cloud-rental',
      provider: 'other',
      actor_kind: 'system',
    },
    {
      name: 'Bad',
      hosting_kind: 'cloud-rental',
      provider: 'other',
      links: [{ title: 'x', url: 'https://secret:password@example.com' }],
    },
  ]) {
    const response = await call('create_hosting', args);
    expect(response.ok).toBe(false);
    expect(response.raw).not.toContain('password');
  }
  expect((await call('get_hosting', { id: 'invalid' })).ok).toBe(false);
  expect(
    (await call('list_changes', { cursor: '9999999999999999999' })).ok,
  ).toBe(false);
  expect((await call('list_changes', { origin: 'api' })).ok).toBe(false);
  const journal = await call('list_changes', {
    origin: 'mcp',
    object_id: created.id,
  });
  expect(journal.ok).toBe(true);
  expect(journal.data.items).toMatchObject([
    { origin: 'mcp', object_id: created.id },
  ]);
});

test('public transport denies every method before tool dispatch', async () => {
  const count = async () =>
    (await pool.query('SELECT count(*) FROM audit_events')).rows;
  const before = await count();
  for (const headers of [
    new Headers(),
    new Headers({ 'x-atlas-agent': 'agent' }),
    new Headers({ cookie: 'atlas_session=' + browserToken }),
  ]) {
    for (const [method, handle] of Object.entries({ GET, POST, DELETE })) {
      for (const operation of ['tools/list', 'get_hosting', 'create_hosting']) {
        const body =
          operation === 'tools/list'
            ? { method: operation }
            : {
                method: 'tools/call',
                params: { name: operation, arguments: {} },
              };
        const response = await handle(
          new Request('http://atlas/api/mcp', {
            method,
            headers,
            body:
              method === 'POST'
                ? JSON.stringify({ jsonrpc: '2.0', id: 1, ...body })
                : undefined,
          }),
        );
        expect(response.status).toBe(401);
        expect(response.headers.get('www-authenticate')).toContain('Bearer');
      }
    }
  }
  expect(await count()).toEqual(before);
  expect(
    await saveEntity('Team', null, { name: 'Команда редактора' }),
  ).toMatchObject({ ok: true });
  expect(
    (await pool.query('SELECT actor_kind, origin FROM audit_events')).rows,
  ).toEqual([{ actor_kind: 'user', origin: 'web' }]);
});
