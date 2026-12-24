import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { loadCatalogSearch } from '@/app/catalog/actions';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { referenceTargets } from '@/server/domain/catalog';
import {
  catalogMutation,
  objectList,
} from '@/server/domain/catalog-operations';
import {
  entityFieldsSchemas,
  objectTypes,
} from '@/server/domain/catalog-schema';
import { creationOrder } from '@/server/domain/desired-state';
import { loginAs } from './auth-fixtures';
import {
  callTool,
  clearCatalog,
  confirmArchiveTool,
  mcpRequest,
} from './catalog-fixtures';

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

type Change = {
  index: number;
  object_type: string;
  slug: string;
  action: string;
  revision: number | null;
  fields: Record<string, { before: unknown; after: unknown }>;
};
type Plan = {
  plan_id: string;
  summary: Record<string, number>;
  changes: Change[];
  errors: {
    index: number;
    slug: string | null;
    error: {
      code: string;
      issues?: { path: unknown[] }[];
      existing?: { slug: string };
    };
  }[];
  applied?: boolean;
  objects?: { slug: string; id: string }[];
  error?: { code: string; plan?: Plan };
  items?: Record<string, unknown>[];
  total?: number;
};
const call = (name: string, args: unknown = {}, agent?: string) =>
  callTool<Plan>(name, args, agent);
const plan = async (objects: unknown[], agent?: string) => {
  const result = await call('plan_changes', { objects }, agent);
  expect(result.ok, result.raw).toBe(true);
  return result.data;
};
const apply = (objects: unknown[], plan_id: string, agent?: string) =>
  call('apply_changes', { objects, plan_id }, agent);
const bySlug = async (table: string, slug: string) =>
  (await pool.query(`SELECT id, revision FROM ${table} WHERE slug=$1`, [slug]))
    .rows[0] as { id: string; revision: number } | undefined;
const changesCount = async () =>
  (await pool.query('SELECT count(*)::int AS count FROM audit_events')).rows[0]
    .count as number;

test('plan_changes logs a missing PostgreSQL column while returning a public error', async () => {
  await pool.query(
    'ALTER TABLE service_environments RENAME COLUMN web_exposure TO web_exposure_test',
  );
  const output = vi.spyOn(console, 'log');
  try {
    const result = await call('plan_changes', {
      objects: [
        { object_type: 'Service', slug: 'test', fields: { name: 'Test' } },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.data.error?.code).toBe('SERVICE_UNAVAILABLE');
    expect(result.raw).not.toContain('web_exposure');
    expect(output).toHaveBeenCalledWith(
      expect.stringContaining(
        '"event":"MCP_TOOL_FAILED","operation":"plan_changes"',
      ),
    );
    expect(output.mock.calls.flat().join()).toContain(
      '"code":"42703","missingColumn":"web_exposure"',
    );
  } finally {
    output.mockRestore();
    await pool.query(
      'ALTER TABLE service_environments RENAME COLUMN web_exposure_test TO web_exposure',
    );
  }
});

test('tool schemas publish uuid format without regex and describe the catalog', async () => {
  const { payload } = await mcpRequest('tools/list', {});
  const tools = payload.result.tools as {
    name: string;
    inputSchema: unknown;
  }[];
  const uuidPattern = (z.toJSONSchema(z.uuid()) as { pattern: string }).pattern;
  for (const tool of tools)
    expect(JSON.stringify(tool.inputSchema)).not.toContain(
      JSON.stringify(uuidPattern),
    );
  const schema = JSON.stringify(
    tools.find((tool) => tool.name === 'create_service')?.inputSchema,
  );
  const uuidFields = schema.split('"format":"uuid"').length - 1;
  expect(uuidFields).toBeGreaterThanOrEqual(8);
  expect((await call('get_service', { id: 'not-a-uuid' })).ok).toBe(false);

  const catalog = (await call('describe_catalog')).data as unknown as {
    creation_order: string[];
    types: Record<
      string,
      {
        fields: Record<string, { enum?: string[] }>;
        references: Record<string, string>;
      }
    >;
  };
  expect(catalog.creation_order).toHaveLength(11);
  expect(Object.keys(catalog.types).toSorted()).toEqual(
    [...catalog.creation_order].toSorted(),
  );
  const service = catalog.types.Service;
  expect(service.fields).toHaveProperty('product');
  expect(service.fields).not.toHaveProperty('product_id');
  expect(JSON.stringify(service.fields.kind)).toContain('"enum":["api"');
  expect(service.references).toMatchObject({
    product: 'Product',
    owner_team: 'Team',
    'hosts[].host': 'Host (runs_on)',
    'dependencies[].depends_on_service': 'Service (depends_on)',
  });
  expect(catalog.types.DataResource.references).toMatchObject({
    host: 'Host',
    kubernetes_cluster: 'KubernetesCluster',
    hosting: 'Hosting',
  });
});

test('MCP covers every catalog type and every single-target reference', async () => {
  for (const type of objectTypes) {
    for (const key of Object.keys(entityFieldsSchemas[type].shape))
      if (key.endsWith('_id')) expect(referenceTargets).toHaveProperty(key);
  }
  expect([...creationOrder].toSorted()).toEqual([...objectTypes].toSorted());
  const { payload } = await mcpRequest('tools/list', {});
  const names = (payload.result.tools as { name: string }[]).map(
    (tool) => tool.name,
  );
  for (const type of objectTypes) {
    const singular = type.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
    expect(names).toEqual(
      expect.arrayContaining([`get_${singular}`, `create_${singular}`]),
    );
  }
});

test('search finds link domains, hostings by q and objects across types', async () => {
  const objects = [
    {
      object_type: 'Hosting',
      slug: 'travel-cloud',
      fields: {
        name: 'Travel cloud',
        hosting_kind: 'cloud-rental',
        provider: 'Selectel',
        links: [{ title: 'Панель', url: 'https://my.selectel.ru/travel' }],
      },
    },
    {
      object_type: 'Host',
      slug: 'travel-web',
      fields: {
        name: 'Travel web',
        hosting: 'travel-cloud',
        links: [{ title: 'Сайт', url: 'https://travel.example.com/' }],
      },
    },
    {
      object_type: 'Service',
      slug: 'travel-site',
      fields: {
        name: 'Travel site',
        external_keys: [
          { key: 'argocd:app/site', url: 'https://travel.example.com/argo' },
        ],
      },
    },
  ];
  const planned = await plan(objects);
  expect((await apply(objects, planned.plan_id)).ok).toBe(true);
  expect(
    (await call('list_hosts', { q: 'travel.example.com' })).data.total,
  ).toBe(1);
  expect(
    (await call('list_hostings', { q: 'selectel.ru' })).data,
  ).toMatchObject({ total: 1, items: [{ slug: 'travel-cloud' }] });
  const found = await call('search_catalog', { q: 'TRAVEL.example.com' });
  expect(found.data.items?.map((item) => item.object_type)).toEqual([
    'Service',
    'Host',
  ]);
  expect(
    (await call('search_catalog', { q: 'travel', object_type: 'Service' })).data
      .items,
  ).toEqual([
    {
      object_type: 'Service',
      id: expect.any(String),
      slug: 'travel-site',
      environment: 'production',
      name: 'Travel site',
      archived_at: null,
    },
  ]);
  expect((await call('search_catalog', {})).ok).toBe(false);
  const { payload } = await mcpRequest('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  });
  expect(payload.result.serverInfo).toMatchObject({ version: '0.2.0' });
});

const repositoryUrl = `https://git.example.com/${'very-long-path/'.repeat(40)}catalog`;
const catalogFields: Partial<Record<(typeof objectTypes)[number], object>> = {
  Hosting: { hosting_kind: 'cloud-rental', provider: 'Selectel' },
  DataResource: { kind: 'postgres' },
  Host: {
    hostname: 'host-production.example.com',
    ip_addresses: ['192.0.2.10', '2001:db8::1'],
  },
  Repository: { url: repositoryUrl },
  Service: { external_keys: [{ key: 'argocd:app/catalog' }] },
};

test('every MCP list filters archives before counting and paginating', async () => {
  for (const type of objectTypes) {
    const objects = ['old', 'new'].map((slug) => ({
      object_type: type,
      slug,
      fields: {
        name: 'Запись',
        ...catalogFields[type],
        ...(type === 'Repository'
          ? { url: 'https://git.example.com/' + slug }
          : {}),
        ...(type === 'Service' ? { external_keys: [] } : {}),
      },
    }));
    const planned = await plan(objects);
    const result = await apply(objects, planned.plan_id);
    const old = result.data.objects?.find((item) => item.slug === 'old');
    if (!old) throw Error(type + ': ' + result.raw);
    expect(
      (
        await confirmArchiveTool<Plan>(catalogMutation(type, 'archive').name, {
          id: old.id,
          expected_revision: 1,
        })
      ).ok,
    ).toBe(true);
    const list = objectList(type).name;
    expect((await call(list, { q: 'Запись' })).data).toMatchObject({
      total: 1,
      items: [{ slug: 'new' }],
    });
    expect((await call(list, { archive: 'archived' })).data).toMatchObject({
      total: 1,
      items: [{ slug: 'old' }],
    });
    expect(
      (await call(list, { q: 'Запись', archive: 'all', page_size: 1, page: 2 }))
        .data,
    ).toMatchObject({ total: 2, items: [expect.anything()] });
  }
});

test('web search ranks matches across all object types before limiting the page', async () => {
  const objects = [
    ...objectTypes.map((object_type) => ({
      object_type,
      slug: object_type.toLowerCase(),
      fields: {
        name: `${object_type} Каталог catalog`,
        ...catalogFields[object_type],
      },
    })),
    ...Array.from({ length: 12 }, (_, index) => ({
      object_type: 'Team',
      slug: `partial-${index}`,
      fields: { name: `A catalog ${index}` },
    })),
    {
      object_type: 'Product',
      slug: 'catalog',
      fields: { name: 'Catalog' },
    },
  ];
  const planned = await plan(objects);
  expect((await apply(objects, planned.plan_id)).ok).toBe(true);
  const host = await bySlug('hosts', 'host');
  const archived = await bySlug('teams', 'partial-0');
  if (!host || !archived) throw Error('Search fixtures are missing');
  expect(
    (
      await confirmArchiveTool<Plan>('archive_team', {
        id: archived.id,
        expected_revision: archived.revision,
      })
    ).ok,
  ).toBe(true);

  expect(await call('search_catalog', { q: 'partial-0' })).toMatchObject({
    ok: true,
    data: { total: 0 },
  });
  expect(
    await call('search_catalog', { q: 'catalog', archive: 'archived' }),
  ).toMatchObject({
    ok: true,
    data: { total: 1, items: [{ slug: 'partial-0' }] },
  });
  const all = await call('search_catalog', { q: 'catalog', archive: 'all' });
  expect(all.ok).toBe(true);
  expect(new Set(all.data.items?.map((item) => item.object_type))).toEqual(
    new Set(objectTypes),
  );
  expect(all.data.items?.[0]).toMatchObject({ slug: 'partial-0' });
  expect(await loadCatalogSearch(' CATALOG ')).toMatchObject({
    ok: true,
    value: { total: objects.length - 1 },
  });
  expect(await loadCatalogSearch('partial-0')).toMatchObject({
    ok: true,
    value: { total: 0 },
  });
  expect(await loadCatalogSearch(' CATALOG ', 'all')).toMatchObject({
    ok: true,
    value: {
      total: objects.length,
      items: [
        expect.objectContaining({ slug: 'catalog' }),
        ...Array.from({ length: 9 }, () =>
          expect.objectContaining({ archived_at: null }),
        ),
      ],
    },
  });
  for (const [query, slug, archived_at] of [
    [host.id.toUpperCase(), 'host', null],
    ['HOSTING КАТАЛОГ', 'hosting', null],
    ['HOST-PRODUCTION.example.com', 'host', null],
    ['192.0.2.10', 'host', null],
    ['2001:db8::1', 'host', null],
    [repositoryUrl, 'repository', null],
    ['argocd:app/catalog', 'service', null],
    ['partial-0', 'partial-0', expect.any(String)],
  ] as const) {
    expect(
      await loadCatalogSearch(query, archived_at ? 'archived' : 'active'),
    ).toMatchObject({
      ok: true,
      value: { total: 1, items: [{ slug, archived_at }] },
    });
  }
});

test('batch lookup resolves 40 exact keys including archived and missing ones', async () => {
  const types = ['Team', 'Organization', 'Host', 'ExternalSystem'];
  const objects = Array.from({ length: 38 }, (_, index) => ({
    object_type: types[index % types.length],
    slug: `object-${index}`,
    fields: {
      name: `Object ${index}`,
      external_keys: [{ key: `system:item/${index}` }],
    },
  }));
  const planned = await plan(objects);
  expect(planned.summary).toMatchObject({ create: 38, errors: 0 });
  expect((await apply(objects, planned.plan_id)).ok).toBe(true);
  const team = await bySlug('teams', 'object-0');
  if (!team) throw Error('object-0 is missing');
  await confirmArchiveTool<Plan>('archive_team', {
    id: team.id,
    expected_revision: team.revision,
  });
  const keys = [
    ...objects.map((_, index) => `system:item/${index}`),
    'SYSTEM:item/1',
    'system:item /1',
  ];
  expect(
    await call('find_objects_by_external_keys', {
      keys: keys.slice(0, 2),
      archive: 'archived',
    }),
  ).toMatchObject({
    ok: true,
    data: { items: [{ object: { slug: 'object-0' } }, { object: null }] },
  });
  const lookup = (
    await call('find_objects_by_external_keys', { keys, archive: 'all' })
  ).data as unknown as {
    items: { key: string; object: { slug: string; archived_at: unknown } }[];
  };
  expect(lookup.items).toHaveLength(40);
  expect(lookup.items.map((item) => item.key)).toEqual(keys);
  expect(lookup.items[0].object).toMatchObject({
    slug: 'object-0',
    object_type: 'Team',
    archived_at: expect.any(String),
  });
  expect(lookup.items[2].object).toMatchObject({
    slug: 'object-2',
    object_type: 'Host',
    archived_at: null,
  });
  expect(lookup.items.slice(38).map((item) => item.object)).toEqual([
    null,
    null,
  ]);
  expect(
    (await call('find_objects_by_external_keys', { keys: ['a', 'a'] })).ok,
  ).toBe(false);
  expect((await call('find_objects_by_external_keys', { keys: [] })).ok).toBe(
    false,
  );
});

const shop = [
  {
    object_type: 'Service',
    slug: 'shop-api',
    fields: {
      name: 'SHOP API',
      product: 'shop',
      repositories: [{ repository: 'shop-source' }],
      hosts: [{ host: 'shop-host', runtime: 'docker' }],
      clusters: [{ kubernetes_cluster: 'shop-k8s' }],
      data_resources: [
        { data_resource: 'shop-redis', required: false },
        { data_resource: 'shop-postgres', required: true },
      ],
      dependencies: [{ depends_on_service: 'shop-auth', required: true }],
      external_keys: [{ key: 'argocd:app/shop-api' }],
    },
  },
  { object_type: 'Service', fields: { name: 'SHOP Auth', product: 'shop' } },
  {
    object_type: 'Product',
    slug: 'shop',
    fields: { name: 'SHOP', owner_team: 'shop-team' },
  },
  { object_type: 'Team', slug: 'shop-team', fields: { name: 'SHOP team' } },
  { object_type: 'Host', slug: 'shop-host', fields: { name: 'SHOP host' } },
  {
    object_type: 'KubernetesCluster',
    slug: 'shop-k8s',
    fields: { name: 'SHOP Kubernetes' },
  },
  {
    object_type: 'DataResource',
    slug: 'shop-postgres',
    fields: { name: 'SHOP PostgreSQL', kind: 'postgres', host: 'shop-host' },
  },
  {
    object_type: 'DataResource',
    slug: 'shop-redis',
    fields: { name: 'SHOP Redis', kind: 'redis' },
  },
  {
    object_type: 'Repository',
    slug: 'shop-source',
    fields: { name: 'SHOP source', url: 'https://git.example.com/shop' },
  },
];

test('desired state plans without writes, applies once and repeats without changes', async () => {
  const planned = await plan(shop, 'shop-agent');
  expect(planned.summary).toEqual({
    create: 9,
    update: 0,
    unchanged: 0,
    errors: 0,
  });
  expect(await changesCount()).toBe(0);
  expect((await call('list_services')).data.total).toBe(0);
  const order = planned.changes.map((change) => change.slug);
  expect(order.indexOf('shop-team')).toBeLessThan(order.indexOf('shop'));
  expect(order.indexOf('shop-auth')).toBeLessThan(order.indexOf('shop-api'));
  const api = planned.changes.find((change) => change.slug === 'shop-api');
  expect(api?.fields).toMatchObject({
    product: { before: null, after: 'shop' },
    hosts: { after: [{ host: 'shop-host', runtime: 'docker' }] },
    data_resources: {
      after: [
        { data_resource: 'shop-postgres', required: true },
        { data_resource: 'shop-redis', required: false },
      ],
    },
  });
  expect(JSON.stringify(planned)).not.toMatch(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/,
  );

  const applied = await apply(shop, planned.plan_id, 'shop-agent');
  expect(applied.ok, applied.raw).toBe(true);
  expect(applied.data).toMatchObject({
    applied: true,
    plan_id: planned.plan_id,
  });
  expect(applied.data.objects).toHaveLength(9);
  const events = await pool.query(
    'SELECT DISTINCT transaction_id, origin, actor_kind, actor_label FROM audit_events',
  );
  expect(events.rows).toEqual([
    expect.objectContaining({
      origin: 'mcp',
      actor_kind: 'user',
      actor_label: 'Тестовый редактор',
    }),
  ]);
  expect(await changesCount()).toBe(9);
  const hostId = applied.data.objects?.find(
    (object) => object.slug === 'shop-host',
  )?.id;
  const serviceId = applied.data.objects?.find(
    (object) => object.slug === 'shop-api',
  )?.id;
  const relations = await callTool<{ incoming: unknown[] }>(
    'get_object_relations',
    { object_type: 'Host', id: hostId },
  );
  expect(relations.data.incoming).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ source_id: serviceId, runtime: 'docker' }),
    ]),
  );

  const repeated = await plan(shop);
  expect(repeated.summary).toEqual({
    create: 0,
    update: 0,
    unchanged: 9,
    errors: 0,
  });
  expect((await apply(shop, repeated.plan_id)).data.objects).toEqual([]);
  expect(await changesCount()).toBe(9);

  const partial = [
    {
      object_type: 'Service',
      slug: 'shop-api',
      fields: { description: 'Витрина' },
    },
  ];
  const update = await plan(partial);
  expect(update.changes).toEqual([
    expect.objectContaining({
      action: 'update',
      revision: 1,
      fields: { description: { before: null, after: 'Витрина' } },
    }),
  ]);
  expect((await apply(partial, update.plan_id)).ok).toBe(true);
  const service = await callTool<{ hosts: unknown[]; revision: number }>(
    'get_service',
    { id: serviceId },
  );
  expect(service.data).toMatchObject({
    revision: 2,
    hosts: [{ runtime: 'docker' }],
  });
});

test('desired state refuses stale plans, errors and duplicates without partial writes', async () => {
  const created = await plan(shop);
  await apply(shop, created.plan_id);
  const baseline = await changesCount();

  const contact = [
    {
      object_type: 'Team',
      slug: 'shop-team',
      fields: { contact: 'ops@example.com' },
    },
  ];
  const stale = await plan(contact);
  const team = await bySlug('teams', 'shop-team');
  if (!team) throw Error('shop-team is missing');
  expect(
    (
      await call('update_team', {
        id: team.id,
        name: 'SHOP team renamed',
        expected_revision: team.revision,
      })
    ).ok,
  ).toBe(true);
  const refused = await apply(contact, stale.plan_id);
  expect(refused.ok).toBe(false);
  expect(refused.data.error?.code).toBe('PLAN_CHANGED');
  expect(refused.data.error?.plan?.plan_id).not.toBe(stale.plan_id);
  expect(await changesCount()).toBe(baseline + 1);

  const redis = await bySlug('data_resources', 'shop-redis');
  if (!redis) throw Error('shop-redis is missing');
  await confirmArchiveTool<Plan>('archive_data_resource', {
    id: redis.id,
    expected_revision: redis.revision,
  });
  const broken = [
    { object_type: 'Team', slug: 'ok-team', fields: { name: 'OK team' } },
    {
      object_type: 'Service',
      slug: 'bad-api',
      fields: { name: 'Bad API', hosts: [{ host: 'missing-host' }] },
    },
    {
      object_type: 'Host',
      slug: 'dup-host',
      fields: {
        name: 'Duplicate host',
        external_keys: [{ key: 'argocd:app/shop-api' }],
      },
    },
    { object_type: 'DataResource', slug: 'shop-redis', fields: {} },
    { object_type: 'Team', slug: 'ok-team', fields: { name: 'Twin' } },
    {
      object_type: 'Product',
      slug: 'uuid-product',
      fields: { name: 'UUID', owner_team_id: team.id },
    },
    {
      object_type: 'Service',
      slug: 'cycle-a',
      fields: { name: 'A', dependencies: [{ depends_on_service: 'cycle-b' }] },
    },
    {
      object_type: 'Service',
      slug: 'cycle-b',
      fields: { name: 'B', dependencies: [{ depends_on_service: 'cycle-a' }] },
    },
  ];
  const failed = await plan(broken);
  expect(failed.summary).toMatchObject({ create: 1, errors: 7 });
  expect(failed.errors.map(({ index, error }) => [index, error.code])).toEqual([
    [1, 'INVALID_RELATION'],
    [2, 'EXTERNAL_KEY_CONFLICT'],
    [3, 'ARCHIVED_OBJECT'],
    [4, 'DUPLICATE_OBJECT'],
    [5, 'INVALID_RELATION'],
    [6, 'INVALID_RELATION'],
    [7, 'INVALID_RELATION'],
  ]);
  expect(failed.errors[0].error.issues?.[0].path).toEqual(['hosts', 0, 'host']);
  expect(failed.errors[1].error.existing?.slug).toBe('shop-api');
  const rejected = await apply(broken, failed.plan_id);
  expect(rejected.data.error?.code).toBe('PLAN_HAS_ERRORS');
  expect(await bySlug('teams', 'ok-team')).toBeUndefined();
  expect(await changesCount()).toBe(baseline + 3);
});
