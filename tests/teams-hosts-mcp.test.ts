import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import {
  entityOperation,
  loadArchivePlan,
  loadEntityHistory,
  saveEntity,
} from '@/app/catalog/actions';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { getEntity, getEntityHistory } from '@/server/domain/catalog';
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

type ToolData = {
  items?: {
    origin: string;
    actor_kind: string;
    actor_label: string | null;
    object_id?: string;
  }[];
  total?: number;
  incoming?: unknown[];
  outgoing?: unknown[];
  responsibility?: {
    inherited_from: { id: string } | null;
    owner: { id: string } | null;
  };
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
const findKey = async ({ key }: { key: string }) => {
  const result = await call('find_objects_by_external_keys', { keys: [key] });
  const { items } = result.data as unknown as {
    items: { object: ToolData | null }[];
  };
  return { ...result, data: items[0].object as ToolData };
};

test('MCP exposes Team and Host lifecycle, filters, relations and shared history', async () => {
  const teamResult = await call(
    'create_team',
    { name: 'MCP Team', contact: 'ops@example.com' },
    'catalog-agent',
  );
  expect(teamResult.ok).toBe(true);
  const team = teamResult.data as { id: string; revision: number };
  const accountResult = await call('create_hosting', {
    name: 'MCP Cloud',
    hosting_kind: 'cloud-rental',
    provider: 'other',
    owner_team_id: team.id,
  });
  expect(accountResult.ok).toBe(true);
  const account = accountResult.data as { id: string; revision: number };
  const hostResult = await call(
    'create_host',
    {
      name: 'MCP Host',
      kind: 'vm',
      hostname: 'mcp.prod',
      ip_addresses: ['10.1.0.1'],
      hosting_id: account.id,
    },
    'catalog-agent',
  );
  expect(hostResult.ok).toBe(true);
  const host = hostResult.data as { id: string; revision: number };
  expect(await getEntity(pool, 'Host', host.id)).toMatchObject({
    hostname: 'mcp.prod',
    hosting_id: account.id,
  });
  expect(
    (
      await call('list_hosts', {
        q: '10.1.0.1',
        kind: 'vm',
        hosting_id: account.id,
      })
    ).data.total,
  ).toBe(1);
  expect((await call('list_teams', { q: 'ops@example.com' })).data.total).toBe(
    1,
  );
  const relations = await call('get_object_relations', {
    object_type: 'Host',
    id: host.id,
  });
  expect(relations.data.responsibility).toMatchObject({
    inherited_from: { id: account.id },
    owner: { id: team.id },
  });
  expect(relations.data.outgoing).toHaveLength(1);
  expect(
    (
      await call('get_object_relations', {
        object_type: 'Hosting',
        id: account.id,
      })
    ).data.incoming,
  ).toHaveLength(1);
  for (const [singular, entity] of [
    ['team', team],
    ['host', host],
  ] as const) {
    expect((await call(`get_${singular}`, { id: entity.id })).ok).toBe(true);
    expect(
      (
        await call(`create_${singular}`, {
          name: `MCP ${singular === 'team' ? 'Team' : 'Host'}`,
        })
      ).data.error?.code,
    ).toBe('SLUG_CONFLICT');
    expect(
      (
        await call(
          `update_${singular}`,
          { id: entity.id, name: 'Updated', expected_revision: 1 },
          'catalog-agent',
        )
      ).ok,
    ).toBe(true);
    expect(
      (
        await call(`update_${singular}`, {
          id: entity.id,
          name: 'Stale',
          expected_revision: 1,
        })
      ).data.error?.code,
    ).toBe('REVISION_CONFLICT');
    expect(
      (
        await confirmArchiveTool<ToolData>(`archive_${singular}`, {
          id: entity.id,
          expected_revision: 2,
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await call(`restore_${singular}`, {
          id: entity.id,
          expected_revision: 3,
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await call(`revert_${singular}`, {
          id: entity.id,
          expected_revision: 4,
          target_revision: 1,
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await call(`list_${singular}_history`, { id: entity.id })
      ).data.items?.filter((event) => event.object_id === entity.id),
    ).toHaveLength(5);
  }
  const history = await getEntityHistory(pool, 'Host', host.id);
  expect(history.items.at(-1)).toMatchObject({
    origin: 'mcp',
    actor_kind: 'user',
    actor_label: 'Тестовый редактор',
  });
  expect(
    (await call('list_changes', { object_type: 'Host' })).data.items,
  ).toHaveLength(5);
  expect(
    (await call('create_host', { name: 'Bad', ip_addresses: ['invalid'] })).ok,
  ).toBe(false);
  expect(
    (await call('create_team', { name: 'Bad', lifecycle: 'active' })).ok,
  ).toBe(false);
});

test('web actions use the same validation, revisions, relations and audit as MCP', async () => {
  const team = await saveEntity('Team', null, { name: 'Web Team' });
  expect(team.ok).toBe(true);
  if (!team.ok) throw new Error('Team was not created');
  const host = await saveEntity('Host', null, {
    name: 'Web Host',
    owner_team_id: team.value.id,
  });
  expect(host.ok).toBe(true);
  if (!host.ok) throw new Error('Host was not created');
  const invalid = await saveEntity('Host', null, {
    name: 'Invalid',
    hosting_id: team.value.id,
  });
  expect(invalid).toMatchObject({
    ok: false,
    error: { code: 'INVALID_RELATION' },
  });
  const stale = await saveEntity('Host', host.value.id, {
    name: 'Stale',
    expected_revision: 10,
  });
  expect(stale).toMatchObject({
    ok: false,
    error: { code: 'REVISION_CONFLICT', current: { id: host.value.id } },
  });
  const relations = await loadArchivePlan('Team', team.value.id);
  expect(relations.ok && relations.value.relations.incoming).toHaveLength(1);
  const history = await loadEntityHistory('Host', host.value.id, {});
  expect(history.ok && history.value.items[0]).toMatchObject({
    origin: 'web',
    actor_kind: 'user',
  });
  const plan = await loadArchivePlan('Host', host.value.id);
  if (!plan.ok) throw Error(plan.error.message);
  expect(
    await entityOperation('Host', host.value.id, 'archive', {
      plan_id: plan.value.plan_id,
      expected_revision: 1,
    }),
  ).toMatchObject({ ok: true, value: { revision: 2 } });
});

test('MCP tool discovery publishes usable schemas for both models and relations', async () => {
  const { payload } = await mcpRequest('tools/list', {});
  expect(payload.error).toBeUndefined();
  const tools = payload.result.tools as {
    name: string;
    inputSchema: { properties: Record<string, unknown> };
  }[];
  expect(tools.map((tool) => tool.name)).toEqual(
    expect.arrayContaining([
      'list_teams',
      'list_hosts',
      'create_team',
      'update_host',
      'create_data_resource',
      'update_data_resource',
      'list_external_systems',
      'create_kubernetes_cluster',
      'get_object_relations',
      'find_objects_by_external_keys',
      'describe_catalog',
      'plan_changes',
      'apply_changes',
    ]),
  );
  expect(
    tools.find((tool) => tool.name === 'create_host')?.inputSchema.properties,
  ).toHaveProperty('ip_addresses');
  expect(
    tools.find((tool) => tool.name === 'update_data_resource')?.inputSchema
      .properties,
  ).toHaveProperty('kubernetes_cluster_id');
  for (const name of [
    'create_external_system',
    'update_external_system',
    'list_external_systems',
  ])
    expect(
      tools.find((tool) => tool.name === name)?.inputSchema.properties,
    ).not.toHaveProperty('hosting_id');
  expect(
    tools.find((tool) => tool.name === 'create_team')?.inputSchema.properties,
  ).not.toHaveProperty('lifecycle');
  for (const name of ['create_team', 'update_team'])
    expect(
      tools.find((tool) => tool.name === name)?.inputSchema.properties,
    ).toHaveProperty('external_keys');
  for (const tool of tools) {
    expect(tool.inputSchema.properties).not.toHaveProperty('tags');
    expect(tool.inputSchema.properties).not.toHaveProperty('tag');
  }
  for (const name of ['create_team', 'create_host', 'create_hosting'])
    expect(
      (
        await call(name, {
          name: 'Retired',
          ...(name === 'create_hosting'
            ? { hosting_kind: 'cloud-rental', provider: 'other' }
            : {}),
          tags: [],
        })
      ).ok,
    ).toBe(false);
  for (const name of ['list_teams', 'list_hosts'])
    expect((await call(name, { tag: 'retired' })).ok).toBe(false);
});

test('MCP finds exact keys across catalog types and preserves omitted keys', async () => {
  const key = '84721';
  const namespacedKey = 'new-cloud:group/DevOps';
  const team = (
    await call('create_team', {
      name: 'Operations',
      external_keys: [{ key: `  ${key}  ` }, { key: namespacedKey }],
    })
  ).data;
  expect(team.id).toBeTruthy();
  const lookup = {
    id: team.id,
    slug: 'operations',
    object_type: 'Team',
    archived_at: null,
  };
  await expect(findKey({ key })).resolves.toMatchObject({
    ok: true,
    data: lookup,
  });
  await expect(findKey({ key: namespacedKey })).resolves.toMatchObject({
    ok: true,
    data: lookup,
  });
  for (const missing of [
    '8472',
    'new-cloud:group/Dev',
    'new-cloud:group/devops',
    'another-cloud:group/DevOps',
  ])
    await expect(findKey({ key: missing })).resolves.toMatchObject({
      ok: true,
      data: null,
    });
  await expect(
    call('create_host', {
      name: 'Duplicate',
      external_keys: [{ key }],
    }),
  ).resolves.toMatchObject({
    ok: false,
    data: { error: { code: 'EXTERNAL_KEY_CONFLICT', existing: lookup } },
  });
  await expect(
    call('update_team', {
      id: team.id,
      expected_revision: team.revision,
      name: 'Renamed',
    }),
  ).resolves.toMatchObject({ ok: true });
  await expect(findKey({ key })).resolves.toMatchObject({
    ok: true,
    data: lookup,
  });
  await expect(
    confirmArchiveTool<ToolData>('archive_team', {
      id: team.id,
      expected_revision: 2,
    }),
  ).resolves.toMatchObject({ ok: true });
  await expect(findKey({ key })).resolves.toMatchObject({
    ok: true,
    data: null,
  });
});

test('Repository shares URL uniqueness, revisions, search and history between web and MCP', async () => {
  const fields = {
    name: 'Shop Platform',
    url: 'https://EXAMPLE.org/Commerce/shop.git/',
    kind: 'application',
    default_branch: 'main',
    external_keys: [{ key: 'gitlab:project/42' }],
  };
  const canonical = 'https://example.org/Commerce/shop';
  const results = await Promise.all([
    call('create_repository', fields, 'inventory'),
    call(
      'create_repository',
      { ...fields, name: 'Duplicate', url: canonical },
      'inventory',
    ),
  ]);
  for (const result of results) {
    expect(result.data).toMatchObject(
      result.ok
        ? { url: canonical, revision: 1 }
        : { error: { code: 'REPOSITORY_URL_CONFLICT' } },
    );
  }
  const created = results.find((result) => result.ok);
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  const id = created?.data.id;
  expect(id).toBeDefined();
  expect((await findKey({ key: 'gitlab:project/42' })).data).toMatchObject({
    id,
    object_type: 'Repository',
  });
  expect(
    (
      await call('list_repositories', {
        q: '/Commerce/shop',
        kind: 'application',
      })
    ).data,
  ).toMatchObject({ total: 1, items: [{ id, url: canonical }] });
  expect(
    (await call('list_repositories', { kind: 'gitops' })).data,
  ).toMatchObject({ total: 0 });
  expect((await call('get_repository', { id })).data).toMatchObject({
    id,
    default_branch: 'main',
  });

  const saved = await saveEntity('Repository', id ?? null, {
    ...fields,
    expected_revision: 1,
    default_branch: 'stable',
  });
  expect(saved).toMatchObject({ ok: true });
  const stale = await call('update_repository', {
    id,
    ...fields,
    expected_revision: 1,
  });
  expect(stale.data.error?.code).toBe('REVISION_CONFLICT');
  expect(
    (
      await confirmArchiveTool<ToolData>('archive_repository', {
        id,
        expected_revision: 2,
      })
    ).data,
  ).toMatchObject({ revision: 3 });
  expect(
    (await call('create_repository', { ...fields, name: 'Another duplicate' }))
      .data,
  ).toMatchObject({
    error: {
      code: 'REPOSITORY_URL_CONFLICT',
      existing: { id, archived_at: expect.any(String) },
    },
  });
  expect(
    (await call('list_repositories', { archive: 'active' })).data,
  ).toMatchObject({ total: 0 });
  expect(
    (await call('restore_repository', { id, expected_revision: 3 })).data,
  ).toMatchObject({ revision: 4 });
  expect(
    (
      await call('revert_repository', {
        id,
        expected_revision: 4,
        target_revision: 1,
      })
    ).data,
  ).toMatchObject({ id, revision: 5, default_branch: 'main' });
  for (const url of [
    'ssh://example.org/repo',
    'https://user:password@example.org/repo',
    'https://example.org/repo?token=secret',
    'https://example.org/repo#ref',
  ]) {
    expect((await call('create_repository', { ...fields, url })).ok).toBe(
      false,
    );
  }
  const history = (await call('list_repository_history', { id })).data.items;
  expect(history?.map((item) => item.origin)).toEqual([
    'mcp',
    'mcp',
    'mcp',
    'web',
    'mcp',
  ]);
  expect(
    (await call('list_changes', { object_type: 'Repository' })).data.items,
  ).toEqual(history);
});

test('MCP DataResource and ExternalSystem share web validation, revision and audit', async () => {
  const cluster = (
    await call('create_kubernetes_cluster', {
      name: 'Kubernetes production',
      management: 'self-managed',
    })
  ).data;
  expect(cluster.id).toBeDefined();
  const fields = {
    name: 'Managed cache',
    kind: 'redis',
    kubernetes_cluster_id: cluster.id,
    external_keys: [{ key: 'cache:42' }],
  };
  const data = await call('create_data_resource', fields, 'catalog-agent');
  expect(data).toMatchObject({
    ok: true,
    data: { kind: 'redis', revision: 1 },
  });
  const id = data.data.id;
  expect(id).toBeDefined();
  expect(
    (await call('list_data_resources', { kind: 'redis', q: 'cache:42' })).data,
  ).toMatchObject({
    total: 1,
    items: [expect.objectContaining({ id })],
  });
  expect(
    (
      await call('get_object_relations', {
        object_type: 'KubernetesCluster',
        id: cluster.id,
      })
    ).data,
  ).toMatchObject({
    incoming: [
      expect.objectContaining({ source_id: id, relation_type: 'runs_on' }),
    ],
  });
  const ext = await call('create_external_system', {
    name: 'OPERA',
    external_keys: [{ key: 'opera:42' }],
  });
  expect(ext).toMatchObject({ ok: true, data: { revision: 1 } });
  for (const [key, objectType, objectId] of [
    ['cache:42', 'DataResource', id],
    ['opera:42', 'ExternalSystem', ext.data.id],
  ]) {
    expect((await findKey({ key: String(key) })).data).toMatchObject({
      id: objectId,
      object_type: objectType,
    });
  }
  expect(
    (
      await call('create_external_system', {
        name: 'Duplicate',
        external_keys: fields.external_keys,
      })
    ).data,
  ).toMatchObject({
    error: { code: 'EXTERNAL_KEY_CONFLICT', existing: { id } },
  });
  expect(ext.data).not.toHaveProperty('hosting_id');
  for (const [tool, input] of [
    [
      'create_external_system',
      { name: 'With account', hosting_id: cluster.id },
    ],
    ['list_external_systems', { hosting_id: cluster.id }],
    ['create_data_resource', { ...fields, host_id: cluster.id }],
    ['create_data_resource', { ...fields, host_ids: [cluster.id] }],
  ] as const)
    expect((await call(tool, input)).ok).toBe(false);
  const invalid = {
    ...fields,
    kubernetes_cluster_id: null,
    host_id: cluster.id,
    expected_revision: 1,
  };
  expect(
    (await call('update_data_resource', { ...invalid, id })).data,
  ).toMatchObject({
    error: { code: 'INVALID_RELATION' },
  });
  expect(await saveEntity('DataResource', id ?? null, invalid)).toMatchObject({
    ok: false,
    error: { code: 'INVALID_RELATION' },
  });
  expect(
    await saveEntity('DataResource', id ?? null, {
      ...fields,
      name: 'Cache from form',
      expected_revision: 1,
    }),
  ).toMatchObject({ ok: true });
  expect(
    (
      await call('update_data_resource', {
        ...fields,
        id,
        expected_revision: 1,
      })
    ).data,
  ).toMatchObject({
    error: { code: 'REVISION_CONFLICT' },
  });
  for (const [tool, objectId, revision] of [
    ['data_resource', id, 2] as const,
    ['external_system', ext.data.id, 1] as const,
  ]) {
    expect(
      await confirmArchiveTool<ToolData>(`archive_${tool}`, {
        id: objectId,
        expected_revision: revision,
      }),
    ).toMatchObject({ ok: true });
    expect(
      await call(`restore_${tool}`, {
        id: objectId,
        expected_revision: revision + 1,
      }),
    ).toMatchObject({ ok: true });
    expect(
      await call(`revert_${tool}`, {
        id: objectId,
        expected_revision: revision + 2,
        target_revision: 1,
      }),
    ).toMatchObject({ ok: true });
    expect((await call(`get_${tool}`, { id: objectId })).data).toMatchObject({
      id: objectId,
      revision: revision + 3,
    });
    expect(
      (await call(`list_${tool}_history`, { id: objectId })).data.items,
    ).toHaveLength(revision + 3);
  }
});

test('organization CRUD and its three source relations share validation and audit across web and MCP', async () => {
  const organization = await call(
    'create_organization',
    { name: 'Гранд Отель', external_keys: [{ key: 'inn:0000000001' }] },
    'catalog-agent',
  );
  expect(organization.ok).toBe(true);
  const { id } = organization.data;
  expect(
    (await call('list_organizations', { q: 'гранд отель' })).data.total,
  ).toBe(1);
  expect(
    await saveEntity('Team', null, {
      name: 'Команда без действительной организации',
      organization_id: randomUUID(),
    }),
  ).toMatchObject({ ok: false, error: { code: 'INVALID_RELATION' } });
  expect((await findKey({ key: 'inn:0000000001' })).data).toMatchObject({
    id,
    object_type: 'Organization',
  });
  expect(
    (await call('create_organization', { name: 'Гранд Отель' })).data.error
      ?.code,
  ).toBe('SLUG_CONFLICT');

  const team = await saveEntity('Team', null, {
    name: 'Служба отеля',
    organization_id: id,
  });
  expect(team.ok).toBe(true);
  if (!team.ok) throw Error(team.error.message);
  const account = await call('create_hosting', {
    name: 'Cloud',
    hosting_kind: 'cloud-rental',
    provider: 'Selectel',
    organization_id: id,
    owner_team_id: team.value.id,
  });
  const external = await call('create_external_system', {
    name: 'OPERA API',
    organization_id: id,
  });
  expect(account.ok && external.ok).toBe(true);
  expect((await call('list_teams', { organization_id: id })).data.total).toBe(
    1,
  );
  expect(
    (await call('list_external_systems', { organization_id: id })).data.total,
  ).toBe(1);
  const sources = [
    ['Team', team.value.id, 'belongs_to_organization'],
    ['Hosting', account.data.id, 'legally_owned_by'],
    ['ExternalSystem', external.data.id, 'legally_owned_by'],
  ] as const;
  const incoming = await call('get_object_relations', {
    object_type: 'Organization',
    id,
  });
  expect(incoming.data.incoming).toHaveLength(3);
  for (const [object_type, source_id, relation_type] of sources) {
    expect(incoming.data.incoming).toContainEqual(
      expect.objectContaining({
        source_type: object_type,
        source_id,
        relation_type,
      }),
    );
    const outgoing = await call('get_object_relations', {
      object_type,
      id: source_id,
    });
    expect(outgoing.data.outgoing).toContainEqual(
      expect.objectContaining({
        target_type: 'Organization',
        target_id: id,
        relation_type,
      }),
    );
  }
  expect(
    (
      await call('get_object_relations', {
        object_type: 'Hosting',
        id: account.data.id,
      })
    ).data.responsibility?.owner?.id,
  ).toBe(team.value.id);

  expect(
    (
      await call('update_organization', {
        id,
        name: 'Гранд Отель Плюс',
        expected_revision: 1,
      })
    ).ok,
  ).toBe(true);
  expect(
    (
      await call('update_organization', {
        id,
        name: 'Конфликт',
        expected_revision: 1,
      })
    ).data.error?.code,
  ).toBe('REVISION_CONFLICT');
  expect(
    (
      await confirmArchiveTool<ToolData>('archive_organization', {
        id,
        expected_revision: 2,
      })
    ).ok,
  ).toBe(true);
  expect(
    (await call('list_organizations', { archive: 'archived' })).data.total,
  ).toBe(1);
  const rejected = await saveEntity('Team', null, {
    name: 'Другая команда',
    organization_id: id,
  });
  expect(rejected).toMatchObject({
    ok: false,
    error: { code: 'INVALID_RELATION' },
  });
  expect(
    (
      await call('create_external_system', {
        name: 'Другая система',
        organization_id: id,
      })
    ).data.error?.code,
  ).toBe('INVALID_RELATION');
  expect(
    await saveEntity('Team', team.value.id, {
      name: team.value.name,
      expected_revision: team.value.revision,
      organization_id: id,
    }),
  ).toMatchObject({
    ok: false,
    error: { code: 'REVISION_CONFLICT', current: { organization_id: null } },
  });
  expect(
    (await call('get_hosting', { id: account.data.id })).data,
  ).toMatchObject({
    owner_team_id: team.value.id,
    organization_id: null,
    revision: 2,
  });
  expect(
    (await call('get_object_relations', { object_type: 'Organization', id }))
      .data.incoming,
  ).toHaveLength(0);
  expect(
    (await call('restore_organization', { id, expected_revision: 3 })).ok,
  ).toBe(true);
  expect(
    (
      await call('revert_organization', {
        id,
        expected_revision: 4,
        target_revision: 1,
      })
    ).ok,
  ).toBe(true);
  expect((await call('get_organization', { id })).data).toMatchObject({
    name: 'Гранд Отель',
    slug: 'grand-otel',
    revision: 5,
  });
  const history = await call('list_organization_history', { id });
  expect(history.data.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        action: 'create',
        object_id: id,
        actor_label: 'Тестовый редактор',
        origin: 'mcp',
      }),
      expect.objectContaining({
        action: 'create',
        object_id: team.value.id,
        origin: 'web',
        related_object_ids: [id],
      }),
      ...sources.map(([, source_id]) =>
        expect.objectContaining({
          action: 'update',
          object_id: source_id,
          related_object_ids: [id],
          changed_fields: ['organization_id'],
        }),
      ),
    ]),
  );
  expect(
    (await call('list_changes', { object_type: 'Organization' })).data.items,
  ).toHaveLength(5);
});

test('MCP repeats SHOP → shop-api with two placements and two data resources without duplicates', async () => {
  const make = async (tool: string, args: unknown) => {
    const result = await call(tool, args, 'shop-agent');
    expect(result.ok, result.raw).toBe(true);
    expect(result.data.id).toEqual(expect.any(String));
    return result.data.id as string;
  };
  const team = await make('create_team', { name: 'SHOP team' });
  const host = await make('create_host', { name: 'SHOP host' });
  const cluster = await make('create_kubernetes_cluster', {
    name: 'SHOP Kubernetes',
  });
  const postgres = await make('create_data_resource', {
    name: 'SHOP PostgreSQL',
    kind: 'postgres',
  });
  const redis = await make('create_data_resource', {
    name: 'SHOP Redis',
    kind: 'redis',
  });
  const repository = await make('create_repository', {
    name: 'SHOP source',
    url: 'https://git.example.com/shop',
  });
  const system = await make('create_external_system', {
    name: 'External system',
  });
  const productInput = { name: 'SHOP', owner_team_id: team };
  const product = await make('create_product', productInput);
  const args = {
    name: 'SHOP API',
    product_id: product,
    repositories: [{ repository_id: repository }],
    hosts: [{ host_id: host, runtime: 'docker' }],
    clusters: [{ kubernetes_cluster_id: cluster }],
    data_resources: [
      { data_resource_id: postgres, required: true },
      { data_resource_id: redis, required: false },
    ],
    integrations: [
      {
        external_system_id: system,
        required: null,
        purpose: 'Статус заказов',
        protocol: 'http',
      },
    ],
    external_keys: [{ key: 'argocd:app/shop-api' }],
  };
  const service = await make('create_service', args);
  expect((await call('create_product', productInput)).data.error).toMatchObject(
    {
      code: 'SLUG_CONFLICT',
      existing: { id: product },
    },
  );
  expect((await call('create_service', args)).data.error).toMatchObject({
    code: 'SLUG_CONFLICT',
    existing: { id: service },
  });
  expect((await call('list_products')).data.total).toBe(1);
  expect((await call('list_services')).data.total).toBe(1);
  expect((await findKey({ key: 'argocd:app/shop-api' })).data.id).toBe(service);
  expect(
    (await call('create_service', { ...args, name: 'Duplicate key' })).data
      .error,
  ).toMatchObject({
    code: 'EXTERNAL_KEY_CONFLICT',
    existing: { id: service },
  });

  const graph = (
    await call('get_object_relations', { object_type: 'Service', id: service })
  ).data;
  expect(graph.responsibility).toMatchObject({
    owner: { id: team },
    inherited_from: { id: product },
  });
  expect(graph.outgoing).toHaveLength(7);
  const targets = [
    ['Host', host, { relation_type: 'runs_on', runtime: 'docker' }],
    [
      'KubernetesCluster',
      cluster,
      { relation_type: 'runs_on', runtime: 'kubernetes' },
    ],
    ['DataResource', postgres, { relation_type: 'uses', required: true }],
    ['DataResource', redis, { relation_type: 'uses', required: false }],
    ['Repository', repository, { relation_type: 'source_in' }],
    [
      'ExternalSystem',
      system,
      { relation_type: 'integrates_with', protocol: 'http', required: null },
    ],
  ] as const;
  for (const [object_type, id, edge] of targets) {
    const result = await call('get_object_relations', { object_type, id });
    expect(result.data.incoming).toMatchObject([
      { source_id: service, ...edge },
    ]);
  }
  const invalid = {
    ...args,
    id: service,
    expected_revision: 1,
    hosts: [{ host_id: cluster }],
  };
  expect((await call('update_service', invalid)).data.error?.code).toBe(
    'INVALID_RELATION',
  );
  const { id, ...formInput } = invalid;
  expect(await saveEntity('Service', id, formInput)).toMatchObject({
    ok: false,
    error: { code: 'INVALID_RELATION' },
  });
  expect((await call('get_service', { id: service })).data.revision).toBe(1);

  expect(
    (
      await call('update_service', {
        name: args.name,
        product_id: product,
        id: service,
        expected_revision: 1,
        hosts: [{ host_id: host, runtime: 'swarm' }],
      })
    ).data.revision,
  ).toBe(2);
  expect(
    (
      await call('update_service', {
        ...args,
        id: service,
        expected_revision: 1,
      })
    ).data.error?.code,
  ).toBe('REVISION_CONFLICT');
  expect(
    (await call('get_object_relations', { object_type: 'Host', id: host })).data
      .incoming,
  ).toMatchObject([{ source_id: service, runtime: 'swarm' }]);
  expect(
    (
      await call('get_object_relations', {
        object_type: 'KubernetesCluster',
        id: cluster,
      })
    ).data.incoming,
  ).toMatchObject([{ source_id: service, runtime: 'kubernetes' }]);
  expect(
    (await call('list_data_resource_history', { id: redis })).data.items,
  ).toHaveLength(2);
  expect(
    (
      await call('revert_service', {
        id: service,
        expected_revision: 2,
        target_revision: 1,
      })
    ).data.revision,
  ).toBe(3);
  expect(
    (await call('list_service_history', { id: service })).data.items,
  ).toMatchObject([
    { origin: 'mcp', actor_kind: 'user' },
    { origin: 'mcp', actor_kind: 'user' },
    { origin: 'mcp', actor_kind: 'user', actor_label: 'Тестовый редактор' },
  ]);
  expect(
    (await call('get_object_relations', { object_type: 'Host', id: host })).data
      .incoming,
  ).toMatchObject([{ source_id: service, runtime: 'docker' }]);
});

test('MCP stores, preserves and clears Service web access and observability links', async () => {
  const fields = {
    web_exposure: 'no_http',
    monitoring_url: 'https://monitoring.example.com/status/worker',
    metrics_url: 'https://metrics.example.com/d/worker',
    logs_url: 'https://logs.example.com/explore?service=worker',
    error_tracking_url: 'https://errors.example.com/issues/?project=worker',
  };
  const { data: created } = await call('create_service', {
    name: 'Worker',
    ...fields,
  });
  expect(created).toMatchObject({ ...fields, revision: 1 });
  const { data: empty } = await call('create_service', { name: 'Empty' });
  expect(empty).toMatchObject({
    metrics_url: null,
    logs_url: null,
    error_tracking_url: null,
  });
  const identity = { id: created.id, name: 'Worker' };
  expect((await call('get_service', { id: created.id })).data).toMatchObject(
    fields,
  );

  expect(
    (await call('update_service', { ...identity, expected_revision: 1 })).data,
  ).toMatchObject({ ...fields, revision: 2 });
  expect(
    (
      await call('update_service', {
        ...identity,
        expected_revision: 2,
        error_tracking_url: 'https://user:password@monitoring.example.com',
      })
    ).ok,
  ).toBe(false);

  const cleared = {
    web_exposure: null,
    monitoring_url: null,
    metrics_url: null,
    logs_url: null,
    error_tracking_url: null,
  };
  expect(
    (
      await call('update_service', {
        ...identity,
        expected_revision: 2,
        ...cleared,
      })
    ).data,
  ).toMatchObject({ ...cleared, revision: 3 });
  expect(
    (await call('list_service_history', { id: created.id })).data.items,
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        revision: 3,
        changed_fields: expect.arrayContaining(Object.keys(fields)),
      }),
    ]),
  );
});

test('MCP manages attention and filters before pagination', async () => {
  const marked = await call('create_host', {
    name: 'Z Сервер',
    needs_attention: true,
    attention_note: '  Проверить адрес  ',
  });
  expect(marked.ok).toBe(true);
  const { id, revision } = marked.data;
  expect(marked.data).toMatchObject({
    needs_attention: true,
    attention_note: 'Проверить адрес',
  });
  expect((await call('create_host', { name: 'A Сервер' })).ok).toBe(true);

  const list = await call('list_hosts', {
    attention: 'required',
    q: 'Сервер',
    page_size: 1,
  });
  expect(list.data).toMatchObject({ total: 1, items: [{ id }] });
  const search = await call('search_catalog', {
    q: 'Сервер',
    attention: 'clear',
  });
  expect(search.data).toMatchObject({
    total: 1,
    items: [{ name: 'A Сервер' }],
  });

  const preserved = await call('update_host', {
    id,
    expected_revision: revision,
    name: 'Z Сервер',
  });
  expect(preserved.data).toMatchObject({
    needs_attention: true,
    attention_note: 'Проверить адрес',
  });
  const cleared = await call('update_host', {
    id,
    expected_revision: preserved.data.revision,
    name: 'Z Сервер',
    needs_attention: false,
  });
  expect(cleared.data).toMatchObject({
    needs_attention: false,
    attention_note: null,
  });
  expect((await call('list_hosts', { attention: 'required' })).data.total).toBe(
    0,
  );
  const reverted = await call('revert_host', {
    id,
    expected_revision: cleared.data.revision,
    target_revision: revision,
  });
  expect(reverted.data).toMatchObject({
    needs_attention: true,
    attention_note: 'Проверить адрес',
  });
  expect((await getEntityHistory(pool, 'Host', id)).items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        action: 'update',
        origin: 'mcp',
        changed_fields: expect.arrayContaining([
          'needs_attention',
          'attention_note',
        ]),
      }),
    ]),
  );
});

test('MCP requires fresh confirmation even when a team initially has no links', async () => {
  const { data: team } = await call('create_team', { name: 'Дежурные' });
  const args = { id: team.id, expected_revision: 1 };
  const preview = await callTool<{ plan_id: string }>('archive_team', args);
  expect(preview.data).toMatchObject({
    confirmation_required: true,
    relations: { incoming: [], outgoing: [] },
  });
  const host = await call('create_host', {
    name: 'Сервер',
    owner_team_id: team.id,
  });
  if (!host.data.id) throw Error(host.raw);
  const stale = await call('archive_team', {
    ...args,
    plan_id: preview.data.plan_id,
  });
  expect(stale.data.error?.code).toBe('PROPOSAL_CHANGED');
  expect(await getEntity(pool, 'Host', host.data.id)).toMatchObject({
    owner_team_id: team.id,
    revision: 1,
  });
  expect(
    await confirmArchiveTool<ToolData>('archive_team', args),
  ).toMatchObject({ ok: true });
  expect(await getEntity(pool, 'Host', host.data.id)).toMatchObject({
    owner_team_id: null,
    revision: 2,
  });
});
