import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import { POST } from '@/app/api/mcp/route';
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
    'TRUNCATE data_resource_hosts, data_resource_clusters, data_resources, external_dependencies, kubernetes_clusters, repositories, hosts, cloud_accounts, teams, external_keys, audit_events RESTART IDENTITY',
  );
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

const call = async (
  name: string,
  args: unknown = {},
  agent?: string,
): Promise<{ ok: boolean; data: ToolData; raw: string }> => {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };
  if (agent !== undefined) headers['x-atlas-agent'] = agent;
  const response = await POST(
    new Request('http://atlas/api/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    }),
  );
  const body = await response.text();
  const payload = body.includes('data:')
    ? JSON.parse(
        body
          .split('\n')
          .find((line) => line.startsWith('data: '))
          ?.slice(6) ?? '{}',
      )
    : JSON.parse(body);
  if (payload.error)
    return {
      ok: false as const,
      data: { error: payload.error } as ToolData,
      raw: body,
    };
  const result = payload.result;
  const text = result.content[0].text as string;
  const data = (() => {
    try {
      return JSON.parse(text) as ToolData;
    } catch {
      return { error: { code: 'VALIDATION_ERROR' } } as ToolData;
    }
  })();
  return { ok: result.isError !== true, data, raw: body };
};

test('MCP repeats the cloud account cycle and records the agent', async () => {
  const created = await call(
    'create_cloud_account',
    { name: 'MCP Account', provider: 'timeweb' },
    'demo-agent',
  );
  expect(created.ok).toBe(true);
  const account = created.data as { id: string; revision: number };
  expect(await getCloudAccount(pool, account.id)).toMatchObject({
    name: 'MCP Account',
    provider: 'timeweb',
  });
  const listed = await call('list_cloud_accounts', {});
  expect(listed.ok).toBe(true);
  expect(listed.data).toMatchObject({ total: 1 });
  const updated = await call(
    'update_cloud_account',
    {
      id: account.id,
      name: 'Changed',
      provider: 'other',
      expected_revision: 1,
    },
    'demo-agent',
  );
  expect(updated.ok).toBe(true);
  const conflict = await call('update_cloud_account', {
    id: account.id,
    name: 'Lost',
    provider: 'other',
    expected_revision: 1,
  });
  expect(conflict.ok).toBe(false);
  expect(conflict.data).toMatchObject({
    error: { code: 'REVISION_CONFLICT', current: { name: 'Changed' } },
  });
  expect((await getCloudAccount(pool, account.id)).name).toBe('Changed');
  expect(
    (
      await call('archive_cloud_account', {
        id: account.id,
        expected_revision: 2,
      })
    ).ok,
  ).toBe(true);
  expect(
    (
      await call('restore_cloud_account', {
        id: account.id,
        expected_revision: 3,
      })
    ).ok,
  ).toBe(true);
  expect(
    (
      await call('revert_cloud_account', {
        id: account.id,
        expected_revision: 4,
        target_revision: 1,
      })
    ).ok,
  ).toBe(true);
  const history = await call('list_cloud_account_history', { id: account.id });
  expect(history.ok).toBe(true);
  const events = history.data.items ?? [];
  expect(events).toHaveLength(5);
  expect(
    events.every(
      (event) => event.origin === 'mcp' && event.actor_kind === 'agent',
    ),
  ).toBe(true);
  expect(events.at(-1)?.actor_label).toBe('demo-agent');
  const journal = await call('list_changes', { action: 'revert' });
  expect(journal.ok).toBe(true);
  expect(journal.data.items ?? []).toHaveLength(1);
});

test('MCP rejects invalid input, duplicate slug and a legacy api read still works', async () => {
  const blank = await call(
    'create_cloud_account',
    { name: 'Named', provider: 'other' },
    '   ',
  );
  expect(blank.ok).toBe(true);
  const created = blank.data as { id: string; slug: string };
  const history = await call('list_cloud_account_history', { id: created.id });
  expect(history.data.items ?? []).toMatchObject([
    { actor_label: null, actor_kind: 'agent', origin: 'mcp' },
  ]);
  const duplicate = await call('create_cloud_account', {
    name: 'Other',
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
        'create_cloud_account',
        { name: 'Long', provider: 'other' },
        'a'.repeat(201),
      )
    ).ok,
  ).toBe(false);
  for (const args of [
    { q: 'shop' },
    { provider: 'timeweb' },
    { archived: 'all' },
    { page_size: 10000 },
    { unknown: 1 },
  ]) {
    expect((await call('list_cloud_accounts', args)).ok).toBe(false);
  }
  for (const args of [
    { name: 'Bad', provider: '   ' },
    { name: 'Bad', provider: 'other', actor_kind: 'system' },
    {
      name: 'Bad',
      provider: 'other',
      links: [{ title: 'x', url: 'https://secret:password@example.com' }],
    },
  ]) {
    const response = await call('create_cloud_account', args);
    expect(response.ok).toBe(false);
    expect(response.raw).not.toContain('password');
  }
  expect((await call('get_cloud_account', { id: 'invalid' })).ok).toBe(false);
  expect(
    (await call('list_changes', { cursor: '9999999999999999999' })).ok,
  ).toBe(false);
  await pool.query(
    "UPDATE audit_events SET origin = 'api' WHERE object_id = $1",
    [created.id],
  );
  const legacy = await call('list_changes', { origin: 'api' });
  expect(legacy.ok).toBe(true);
  expect(legacy.data.items ?? []).toMatchObject([
    { origin: 'api', object_id: created.id },
  ]);
});
