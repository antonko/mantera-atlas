import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createEntity,
  getEntity,
  getEntityBySlug,
  getEntityHistory,
  getListSummaries,
  getRelations,
  listChanges,
  listEntities,
  operateEntity,
  previewArchive,
  updateEntity,
} from '@/server/domain/catalog';
import {
  type Entity,
  entityFieldsSchemas,
  hostSchema,
  type ObjectType,
} from '@/server/domain/catalog-schema';
import { seed } from '@/server/seed';
import { clearCatalog } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');
const context = { origin: 'import' as const };
function editable(type: ObjectType, entity: Entity) {
  return {
    ...Object.fromEntries(
      Object.entries(entity).filter(
        ([key]) => key in entityFieldsSchemas[type].shape,
      ),
    ),
    expected_revision: entity.revision,
  };
}
beforeEach(async () => {
  await applyMigrations(pool);
  await clearCatalog(pool);
});
afterAll(() => pool.end());

for (const type of ['Team', 'Host'] as const)
  test(`${type}: full lifecycle, revision conflict, immutable UUID and stable slug`, async () => {
    const first = await createEntity(
      pool,
      type,
      { name: 'Команда Сервер' },
      context,
    );
    expect(first).toMatchObject({ slug: 'komanda-server', revision: 1 });
    const changed = await updateEntity(
      pool,
      type,
      first.id,
      { ...editable(type, first), name: 'Другое имя' },
      context,
    );
    expect(changed).toMatchObject({
      id: first.id,
      slug: first.slug,
      revision: 2,
    });
    await expect(
      updateEntity(
        pool,
        type,
        first.id,
        { ...editable(type, first), name: 'Потерянная правка' },
        context,
      ),
    ).rejects.toMatchObject({
      body: { code: 'REVISION_CONFLICT', current: { revision: 2 } },
    });
    const archived = await operateEntity(
      pool,
      type,
      first.id,
      'archive',
      {
        plan_id: (await previewArchive(pool, type, first.id)).plan_id,
        expected_revision: 2,
      },
      context,
    );
    expect(archived.archived_at).toBeTruthy();
    await expect(
      createEntity(pool, type, { name: 'Повтор', slug: first.slug }, context),
    ).rejects.toMatchObject({
      body: {
        code: 'SLUG_CONFLICT',
        existing: { id: first.id, object_type: type },
      },
    });
    const restored = await operateEntity(
      pool,
      type,
      first.id,
      'restore',
      { expected_revision: 3 },
      context,
    );
    expect(restored.archived_at).toBeNull();
    const reverted = await operateEntity(
      pool,
      type,
      first.id,
      'revert',
      { expected_revision: 4, target_revision: 1 },
      context,
    );
    expect(reverted).toMatchObject({
      id: first.id,
      name: first.name,
      revision: 5,
    });
    const history = await getEntityHistory(pool, type, first.id, { limit: 2 });
    expect(history.items.map((event) => event.action)).toEqual([
      'revert',
      'restore',
    ]);
    expect(history.next_cursor).toBeTruthy();
    expect(
      (
        await getEntityHistory(pool, type, first.id, {
          cursor: history.next_cursor,
        })
      ).items,
    ).toHaveLength(3);
    expect((await listChanges(pool, { object_type: type })).items).toHaveLength(
      5,
    );
  });

test('strict fields, IP normalization, ordered unique stack and input validation', async () => {
  for (const input of [
    { name: 'Team', lifecycle: 'active' },
    { name: 'Team', criticality: null },
    { name: 'Team', provider: 'other' },
    {
      name: 'Team',
      external_bindings: [{ system: 'other', external_id: 'team' }],
    },
  ])
    await expect(createEntity(pool, 'Team', input, context)).rejects.toThrow();
  for (const input of [
    { ip_addresses: ['10.0.0.1/24'] },
    { ip_addresses: ['2001:db8::1', '2001:0DB8:0:0:0:0:0:1'] },
    { ip_addresses: ['999.1.1.1'] },
    {
      stack: [
        { name: 'ubuntu', version: '24' },
        { name: 'ubuntu', version: '22' },
      ],
    },
    { stack: [{ name: 'docker', version: '' }] },
    { kind: 'kubernetes' },
    { owner_team_id: randomUUID() },
  ])
    await expect(
      createEntity(pool, 'Host', { name: 'Invalid', ...input }, context),
    ).rejects.toThrow();
  const host = hostSchema.parse(
    await createEntity(
      pool,
      'Host',
      {
        name: 'Server',
        kind: 'vm',
        hostname: 'prod.example',
        ip_addresses: ['10.0.0.1', '2001:0DB8:0:0:0:0:0:1'],
        stack: [
          { name: 'ubuntu', version: '24.04 LTS' },
          { name: 'docker', version: '27' },
        ],
        hosting_scope: 'Production',
      },
      context,
    ),
  );
  expect(host.ip_addresses).toEqual(['10.0.0.1', '2001:db8::1']);
  expect(host.stack.map((item) => item.name)).toEqual(['ubuntu', 'docker']);
});

test('combined filters are applied before pagination; literals, contact, hostname, IP, stack and external keys are searchable', async () => {
  const owner = await createEntity(
    pool,
    'Team',
    { name: 'DevOps', contact: 'ops@example.com' },
    context,
  );
  const account = await createEntity(
    pool,
    'Hosting',
    { name: 'Account', hosting_kind: 'cloud-rental', provider: 'other' },
    context,
  );
  const hostIds: string[] = [];
  for (let index = 0; index < 3; index++) {
    const host = await createEntity(
      pool,
      'Host',
      {
        name: index === 0 ? 'Node 0' : 'Other node',
        slug: `node-${index}`,
        kind: 'vm',
        hostname: `node-${index}`,
        criticality: 'high',
        owner_team_id: owner.id,
        hosting_id: account.id,
        ip_addresses: [`10.0.0.${index + 1}`],
        stack: [{ name: 'ubuntu', version: '24.04' }],
        external_keys:
          index === 0
            ? [
                { key: 'custom-prod:node-id-0' },
                { key: 'a:node', url: 'https://example.com/node' },
              ]
            : [],
      },
      context,
    );
    hostIds.push(host.id);
  }
  const filter = {
    q: 'ubuntu 24.04',
    kind: 'vm',
    criticality: 'high',
    lifecycle: 'active',
    owner_team_id: owner.id,
    hosting_id: account.id,
    page_size: 1,
  };
  const first = await listEntities(pool, 'Host', filter);
  const second = await listEntities(pool, 'Host', { ...filter, page: 2 });
  expect(first.total).toBe(3);
  expect(first.items).toHaveLength(1);
  expect(first.items[0].external_keys).toEqual([
    { key: 'a:node', url: 'https://example.com/node' },
    { key: 'custom-prod:node-id-0', url: null },
  ]);
  expect(second.items[0].id).toBe(hostIds.slice(1).sort()[0]);
  expect(second.items[0].external_keys).toEqual([]);
  for (const item of [...first.items, ...second.items]) {
    expect(await getEntityBySlug(pool, 'Host', item.slug)).toEqual(item);
    expect(await getEntity(pool, 'Host', item.id)).toEqual(item);
  }
  expect(await listEntities(pool, 'Host', { ...filter, page: 4 })).toEqual({
    items: [],
    total: 3,
    page: 4,
    page_size: 1,
  });
  for (const q of ['node-0', '10.0.0.1', 'node-id-0'])
    expect((await listEntities(pool, 'Host', { q })).total).toBe(1);
  expect(
    (
      await listEntities(pool, 'Team', {
        q: 'ops@example.com',
      })
    ).total,
  ).toBe(1);
  expect((await listEntities(pool, 'Host', { q: '%' })).total).toBe(0);
  expect((await listEntities(pool, 'Host', { q: 'all' })).total).toBe(0);
  const archive = await operateEntity(
    pool,
    'Host',
    first.items[0].id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Host', first.items[0].id)).plan_id,
      expected_revision: 1,
    },
    context,
  );
  expect(
    (await listEntities(pool, 'Host', { archive: 'archived' })).items,
  ).toEqual([archive]);
  expect((await listEntities(pool, 'Host', { archive: 'active' })).total).toBe(
    2,
  );
  await expect(listEntities(pool, 'Team', { kind: 'vm' })).rejects.toThrow();
});

test('relations, inherited responsibility, related audit, archive restrictions, revert and FK integrity', async () => {
  let team = await createEntity(pool, 'Team', { name: 'Owner' }, context);
  const secondOwner = await createEntity(
    pool,
    'Team',
    { name: 'Second owner' },
    context,
  );
  const account = await createEntity(
    pool,
    'Hosting',
    {
      name: 'Cloud',
      hosting_kind: 'cloud-rental',
      provider: 'other',
      owner_team_id: team.id,
    },
    context,
  );
  let host = await createEntity(
    pool,
    'Host',
    { name: 'Node', hosting_id: account.id },
    context,
  );
  expect(
    (await getRelations(pool, 'Host', host.id)).responsibility,
  ).toMatchObject({
    owner: { id: team.id },
    inherited_from: { id: account.id },
  });
  host = await updateEntity(
    pool,
    'Host',
    host.id,
    { ...editable('Host', host), owner_team_id: secondOwner.id },
    context,
  );
  expect(
    (await getRelations(pool, 'Host', host.id)).responsibility,
  ).toMatchObject({
    owner: { id: secondOwner.id },
    inherited_from: null,
  });
  host = await updateEntity(
    pool,
    'Host',
    host.id,
    { ...editable('Host', host), owner_team_id: team.id },
    context,
  );
  const ownHistory = await getEntityHistory(pool, 'Team', team.id, {
    scope: 'own',
    limit: 1,
  });
  expect(ownHistory.items).toHaveLength(1);
  expect(ownHistory.items[0].object_id).toBe(team.id);
  const incomingHistory = await getEntityHistory(pool, 'Team', team.id, {
    scope: 'incoming',
    limit: 1,
  });
  expect(incomingHistory.items).toHaveLength(1);
  expect(incomingHistory.items[0].object_id).not.toBe(team.id);
  expect(incomingHistory.next_cursor).not.toBeNull();
  const incomingNext = await getEntityHistory(pool, 'Team', team.id, {
    scope: 'incoming',
    limit: 1,
    cursor: incomingHistory.next_cursor,
  });
  expect(incomingNext.items[0].event_id).not.toBe(
    incomingHistory.items[0].event_id,
  );
  expect(incomingNext.items[0].object_id).not.toBe(team.id);
  const related = (await getEntityHistory(pool, 'Team', team.id)).items;
  expect(
    related.some(
      (event) =>
        event.object_id === host.id &&
        event.related_object_ids.includes(team.id),
    ),
  ).toBe(true);
  expect(
    (await getRelations(pool, 'Hosting', account.id)).incoming,
  ).toHaveLength(1);
  expect((await getRelations(pool, 'Team', team.id)).incoming).toHaveLength(2);
  team = await operateEntity(
    pool,
    'Team',
    team.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Team', team.id)).plan_id,
      expected_revision: team.revision,
    },
    context,
  );
  expect((await getRelations(pool, 'Team', team.id)).incoming).toHaveLength(0);
  host = await getEntity(pool, 'Host', host.id);
  expect(host).toMatchObject({ revision: 4, owner_team_id: null });
  expect(await getEntity(pool, 'Hosting', account.id)).toMatchObject({
    revision: 2,
    owner_team_id: null,
  });
  await expect(
    createEntity(
      pool,
      'Host',
      { name: 'New', owner_team_id: team.id },
      context,
    ),
  ).rejects.toMatchObject({ body: { code: 'INVALID_RELATION' } });
  host = await operateEntity(
    pool,
    'Host',
    host.id,
    'revert',
    { expected_revision: host.revision, target_revision: 3 },
    context,
  );
  expect(host).toMatchObject({ owner_team_id: null, revision: 5 });
  await expect(
    pool.query('DELETE FROM hostings WHERE id=$1', [account.id]),
  ).rejects.toMatchObject({ code: '23001' });
  const rows = await pool.query(
    'SELECT object_type FROM catalog_objects ORDER BY object_type',
  );
  expect(rows.rows.map((row) => row.object_type)).toEqual([
    'Environment',
    'Host',
    'Hosting',
    'Team',
    'Team',
  ]);
});

test('external keys are unique across types and failed audit rolls back the entire aggregate', async () => {
  const externalKey = { key: 'new-cloud:vm/global-id' };
  const account = await createEntity(
    pool,
    'Hosting',
    {
      name: 'Account',
      hosting_kind: 'cloud-rental',
      provider: 'other',
      external_keys: [externalKey],
    },
    context,
  );
  await expect(
    createEntity(
      pool,
      'Host',
      { name: 'Other', external_keys: [externalKey] },
      context,
    ),
  ).rejects.toMatchObject({
    body: {
      code: 'EXTERNAL_KEY_CONFLICT',
      existing: { id: account.id, object_type: 'Hosting' },
    },
  });
  expect((await listEntities(pool, 'Host')).total).toBe(0);
  await pool.query(
    "CREATE FUNCTION reject_catalog_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit unavailable'; END $$",
  );
  await pool.query(
    'CREATE TRIGGER reject_catalog_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION reject_catalog_audit()',
  );
  try {
    await expect(
      updateEntity(
        pool,
        'Hosting',
        account.id,
        { ...editable('Hosting', account), name: 'Must rollback' },
        context,
      ),
    ).rejects.toThrow();
  } finally {
    await pool.query('DROP TRIGGER reject_catalog_audit ON audit_events');
    await pool.query('DROP FUNCTION reject_catalog_audit()');
  }
  expect(await getEntity(pool, 'Hosting', account.id)).toEqual(account);
  expect(
    (await getEntityHistory(pool, 'Hosting', account.id)).items,
  ).toHaveLength(1);
});

test('Team keys support edits, archive and revert', async () => {
  const original = await createEntity(
    pool,
    'Team',
    { name: 'DevOps', external_keys: [{ key: 'gitlab-main:group/60' }] },
    context,
  );
  const changed = await updateEntity(
    pool,
    'Team',
    original.id,
    {
      ...editable('Team', original),
      external_keys: [{ key: 'gitlab-main:group/67' }],
    },
    context,
  );
  const archived = await operateEntity(
    pool,
    'Team',
    original.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Team', original.id)).plan_id,
      expected_revision: changed.revision,
    },
    context,
  );
  expect(archived.external_keys).toEqual(changed.external_keys);
  await expect(
    operateEntity(
      pool,
      'Team',
      original.id,
      'revert',
      { expected_revision: archived.revision, target_revision: 1 },
      context,
    ),
  ).rejects.toMatchObject({ body: { code: 'ARCHIVED_OBJECT' } });
  const restored = await operateEntity(
    pool,
    'Team',
    original.id,
    'restore',
    { expected_revision: archived.revision },
    context,
  );
  const reverted = await operateEntity(
    pool,
    'Team',
    original.id,
    'revert',
    { expected_revision: restored.revision, target_revision: 1 },
    context,
  );
  expect(reverted.external_keys).toEqual(original.external_keys);
  expect(
    (await getEntityHistory(pool, 'Team', original.id)).items,
  ).toHaveLength(5);
});

test('concurrent writes have one winner and one audit event', async () => {
  const host = await createEntity(pool, 'Host', { name: 'Node' }, context);
  const results = await Promise.allSettled(
    ['First', 'Second'].map((name) =>
      updateEntity(
        pool,
        'Host',
        host.id,
        { ...editable('Host', host), name },
        context,
      ),
    ),
  );
  expect(
    results.filter((result) => result.status === 'fulfilled'),
  ).toHaveLength(1);
  expect(results.filter((result) => result.status === 'rejected')).toHaveLength(
    1,
  );
  expect((await getEntityHistory(pool, 'Host', host.id)).items).toHaveLength(2);
});

test('seed preserves manually edited catalog objects on repeat', async () => {
  await seed(pool);
  const team = (await listEntities(pool, 'Team')).items[0];
  const host = (await listEntities(pool, 'Host')).items[0];
  await updateEntity(
    pool,
    'Team',
    team.id,
    { ...editable('Team', team), contact: 'manual@example.com' },
    context,
  );
  await updateEntity(
    pool,
    'Host',
    host.id,
    { ...editable('Host', host), hostname: 'manual.example.com' },
    context,
  );
  const resource = (await listEntities(pool, 'DataResource', { kind: 'redis' }))
    .items[0];
  const edited = await updateEntity(
    pool,
    'DataResource',
    resource.id,
    { ...editable('DataResource', resource), name: 'Manual cache name' },
    context,
  );
  const before = await listChanges(pool, { limit: 100 });
  await seed(pool);
  expect(await listChanges(pool, { limit: 100 })).toEqual(before);
  expect((await listEntities(pool, 'Host')).total).toBe(180);
  expect((await listEntities(pool, 'Team')).total).toBe(2);
  expect((await listEntities(pool, 'ExternalSystem')).total).toBe(2);
  expect((await listEntities(pool, 'Product')).total).toBe(1);
  expect((await listEntities(pool, 'Service')).total).toBe(3);
  const api = await getEntityBySlug(pool, 'Service', 'shop-api');
  const { outgoing } = await getRelations(pool, 'Service', api.id);
  expect(
    outgoing.filter((edge) => edge.relation_type === 'runs_on'),
  ).toHaveLength(2);
  expect(
    outgoing
      .filter((edge) => edge.relation_type === 'uses')
      .map((edge) => edge.environment)
      .sort(),
  ).toEqual(['production', 'production', 'staging']);
  expect(await getEntity(pool, 'DataResource', resource.id)).toEqual(edited);
});

test('catalog defaults to 50 rows and paginates seeded hosts without loss', async () => {
  await seed(pool);
  const ids: string[] = [];
  for (let page = 1; page <= 4; page++) {
    const result = await listEntities(pool, 'Host', { page });
    expect(result).toMatchObject({ page, page_size: 50, total: 180 });
    expect(result.items).toHaveLength(page === 4 ? 30 : 50);
    ids.push(...result.items.map((host) => host.id));
  }
  expect(new Set(ids).size).toBe(180);
  for (const type of ['Team', 'Hosting'] as const)
    expect((await listEntities(pool, type)).page_size).toBe(50);
  expect(
    (await listEntities(pool, 'Host', { page_size: 20 })).items,
  ).toHaveLength(20);

  const query = { kind: 'vm', lifecycle: 'active' };
  const first = await listEntities(pool, 'Host', { ...query, page_size: 10 });
  const second = await listEntities(pool, 'Host', {
    ...query,
    page_size: 10,
    page: 2,
  });
  const all = await listEntities(pool, 'Host', { ...query, page_size: 100 });
  expect(first.total).toBe(all.total);
  expect(second.total).toBe(all.total);
  expect([...first.items, ...second.items]).toEqual(all.items.slice(0, 20));
});

test('all models reject retired tags and tag filters', async () => {
  for (const type of ['Hosting', 'Team', 'Host'] as const) {
    const input = {
      name: 'Without labels',
      ...(type === 'Hosting'
        ? { hosting_kind: 'cloud-rental', provider: 'other' }
        : {}),
    };
    await expect(
      createEntity(pool, type, { ...input, tags: [] }, context),
    ).rejects.toThrow();
    const entity = await createEntity(pool, type, input, context);
    expect(entity).not.toHaveProperty('tags');
    expect((await listEntities(pool, type)).items[0]).not.toHaveProperty(
      'tags',
    );
    await expect(
      listEntities(pool, type, { tag: 'removed' }),
    ).rejects.toThrow();
    await expect(
      updateEntity(
        pool,
        type,
        entity.id,
        { ...editable(type, entity), tags: [] },
        context,
      ),
    ).rejects.toThrow();
    const events = (await getEntityHistory(pool, type, entity.id)).items;
    expect(events).toHaveLength(1);
    expect(events[0].after).not.toHaveProperty('tags');
    expect(events[0].changed_fields).not.toContain('tags');
  }
});

test('list summaries match detail relations, inheritance, archives and page boundaries', async () => {
  const owner = await createEntity(pool, 'Team', { name: 'Владелец' }, context);
  const secondOwner = await createEntity(
    pool,
    'Team',
    { name: 'Другой владелец' },
    context,
  );
  const empty = await createEntity(
    pool,
    'Team',
    { name: 'Без связей' },
    context,
  );
  const account = await createEntity(
    pool,
    'Hosting',
    {
      name: 'Облако',
      hosting_kind: 'cloud-rental',
      provider: 'yandex-cloud',
      owner_team_id: owner.id,
    },
    context,
  );
  const hosts = [];
  for (const [index, fields] of [
    {},
    { owner_team_id: owner.id },
    { owner_team_id: secondOwner.id },
    { hosting_id: null },
  ].entries()) {
    hosts.push(
      await createEntity(
        pool,
        'Host',
        {
          name: `Сервер ${index}`,
          hosting_id: account.id,
          ...fields,
        },
        context,
      ),
    );
  }
  const unassigned = await createEntity(
    pool,
    'Host',
    { name: 'Без ответственных' },
    context,
  );
  await operateEntity(
    pool,
    'Host',
    hosts[0].id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Host', hosts[0].id)).plan_id,
      expected_revision: 1,
    },
    context,
  );
  await operateEntity(
    pool,
    'Team',
    owner.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Team', owner.id)).plan_id,
      expected_revision: 1,
    },
    context,
  );
  for (const [type, items] of [
    ['Host', [...hosts, unassigned]],
    ['Hosting', [account]],
    ['Team', [owner, secondOwner, empty]],
  ] as const) {
    const summaries = await getListSummaries(
      pool,
      type,
      await Promise.all(items.map((item) => getEntity(pool, type, item.id))),
    );
    expect(Object.keys(summaries)).toEqual(items.map((item) => item.id));
    for (const item of items) {
      const detail = await getRelations(pool, type, item.id);
      expect(summaries[item.id].relations).toBe(
        detail.incoming.length + detail.outgoing.length,
      );
      expect(summaries[item.id].responsibility).toEqual(detail.responsibility);
    }
    if (type === 'Hosting') expect(summaries[account.id].hosts).toBe(2);
    if (type === 'Team') expect(summaries[empty.id].relations).toBe(0);
  }
  const page = await getListSummaries(pool, 'Host', [
    await getEntity(pool, 'Host', hosts[0].id),
  ]);
  expect(Object.keys(page)).toEqual([hosts[0].id]);
  expect(page[hosts[0].id].responsibility.owner).toBeNull();
  expect(await getListSummaries(pool, 'Host', [])).toEqual({});
});

test('DataResource replaces its one placement, tracks reverse links and checks archived targets on revert', async () => {
  const host = await createEntity(pool, 'Host', { name: 'Node A' }, context);
  const cluster = await createEntity(
    pool,
    'KubernetesCluster',
    { name: 'Production' },
    context,
  );
  const fields = { name: 'Shared cache', kind: 'redis' };
  const resource = await createEntity(
    pool,
    'DataResource',
    { ...fields, host_id: host.id },
    context,
  );
  expect((await getRelations(pool, 'Host', host.id)).incoming).toEqual([
    expect.objectContaining({
      relation_type: 'runs_on',
      source_id: resource.id,
    }),
  ]);

  const changed = await updateEntity(
    pool,
    'DataResource',
    resource.id,
    {
      ...fields,
      kubernetes_cluster_id: cluster.id,
      expected_revision: 1,
    },
    context,
  );
  expect(changed).toMatchObject({
    revision: 2,
    host_id: null,
    kubernetes_cluster_id: cluster.id,
  });
  expect((await getRelations(pool, 'Host', host.id)).incoming).toEqual([]);
  expect(
    (await getRelations(pool, 'KubernetesCluster', cluster.id)).incoming,
  ).toHaveLength(1);
  expect(
    (await getEntityHistory(pool, 'Host', host.id)).items[0],
  ).toMatchObject({
    object_id: resource.id,
    changed_fields: expect.arrayContaining([
      'host_id',
      'kubernetes_cluster_id',
    ]),
  });

  await expect(
    updateEntity(
      pool,
      'DataResource',
      resource.id,
      {
        ...fields,
        host_id: cluster.id,
        expected_revision: 2,
      },
      context,
    ),
  ).rejects.toMatchObject({ body: { code: 'INVALID_RELATION' } });
  expect(await getEntity(pool, 'DataResource', resource.id)).toEqual(changed);
  expect(
    (await getEntityHistory(pool, 'DataResource', resource.id)).items,
  ).toHaveLength(2);

  await operateEntity(
    pool,
    'KubernetesCluster',
    cluster.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'KubernetesCluster', cluster.id))
        .plan_id,
      expected_revision: 1,
    },
    context,
  );
  expect(await getEntity(pool, 'DataResource', resource.id)).toMatchObject({
    kubernetes_cluster_id: null,
    revision: 3,
  });
  expect(
    (await getRelations(pool, 'DataResource', resource.id)).outgoing,
  ).toEqual([]);
  expect(
    await operateEntity(
      pool,
      'DataResource',
      resource.id,
      'revert',
      { expected_revision: 3, target_revision: 1 },
      context,
    ),
  ).toMatchObject({
    revision: 4,
    host_id: host.id,
    kubernetes_cluster_id: null,
  });
  await operateEntity(
    pool,
    'KubernetesCluster',
    cluster.id,
    'restore',
    { expected_revision: 2 },
    context,
  );
  expect(
    await operateEntity(
      pool,
      'DataResource',
      resource.id,
      'revert',
      { expected_revision: 4, target_revision: 2 },
      context,
    ),
  ).toMatchObject({
    revision: 5,
    host_id: host.id,
    kubernetes_cluster_id: null,
  });
});

test('managed DataResource and cluster inherit owners, external systems keep only explicit responsibility', async () => {
  const team = await createEntity(pool, 'Team', { name: 'Platform' }, context);
  const owner = await createEntity(pool, 'Team', { name: 'Support' }, context);
  const account = await createEntity(
    pool,
    'Hosting',
    {
      name: 'Cloud',
      hosting_kind: 'cloud-rental',
      provider: 'other',
      owner_team_id: team.id,
    },
    context,
  );
  const fields = {
    name: 'Orders',
    kind: 'postgres',
    hosting_id: account.id,
    stack: [{ name: 'postgres', version: '16.4' }],
    hosting_scope: 'Orders production',
  };
  const resource = await createEntity(pool, 'DataResource', fields, context);
  const external = await createEntity(
    pool,
    'ExternalSystem',
    {
      name: 'Postbox',
    },
    context,
  );
  const cluster = await createEntity(
    pool,
    'KubernetesCluster',
    {
      name: 'Production',
      management: 'managed',
      hosting_id: account.id,
    },
    context,
  );
  const responsibility = {
    owner: expect.objectContaining({ id: team.id }),
    inherited_from: expect.objectContaining({ id: account.id }),
  };
  for (const [type, entity] of [
    ['DataResource', resource],
    ['KubernetesCluster', cluster],
  ] as const) {
    expect((await getRelations(pool, type, entity.id)).responsibility).toEqual(
      responsibility,
    );
    expect(
      (await getListSummaries(pool, type, [entity]))[entity.id].responsibility,
    ).toEqual(responsibility);
  }
  expect(
    (await getRelations(pool, 'ExternalSystem', external.id)).responsibility,
  ).toEqual({
    owner: null,
    inherited_from: null,
  });
  expect(
    (await getListSummaries(pool, 'ExternalSystem', [external]))[external.id]
      .responsibility,
  ).toEqual({
    owner: null,
    inherited_from: null,
  });
  expect(
    (await getRelations(pool, 'Hosting', account.id)).incoming
      .map((row) => row.source_type)
      .sort(),
  ).toEqual(['DataResource', 'KubernetesCluster']);
  expect(
    await listEntities(pool, 'DataResource', {
      q: 'postgres 16.4',
      kind: 'postgres',
      hosting_id: account.id,
    }),
  ).toMatchObject({
    total: 1,
    items: [expect.objectContaining({ id: resource.id })],
  });
  await updateEntity(
    pool,
    'DataResource',
    resource.id,
    {
      ...fields,
      owner_team_id: owner.id,
      expected_revision: 1,
    },
    context,
  );
  expect(
    (await getRelations(pool, 'DataResource', resource.id)).responsibility,
  ).toEqual({
    owner: expect.objectContaining({ id: owner.id }),
    inherited_from: null,
  });
  const host = await createEntity(pool, 'Host', { name: 'Node' }, context);
  for (const badInput of [
    { name: 'Without kind' },
    { name: 'Unknown kind', kind: 'sqlite' },
    {
      name: 'Multiple launch targets',
      kind: 'redis',
      host_id: host.id,
      kubernetes_cluster_id: cluster.id,
    },
    {
      name: 'Mixed',
      kind: 'redis',
      host_id: host.id,
      hosting_id: account.id,
    },
  ]) {
    await expect(
      createEntity(pool, 'DataResource', badInput, context),
    ).rejects.toMatchObject({ name: 'ZodError' });
  }
});

test('DataResource rolls back placement together with failed external key claim', async () => {
  const host = await createEntity(pool, 'Host', { name: 'Node' }, context);
  const externalKeys = [{ key: 'provider:42' }];
  await createEntity(
    pool,
    'ExternalSystem',
    { name: 'OPERA', external_keys: externalKeys },
    context,
  );
  const resource = await createEntity(
    pool,
    'DataResource',
    { name: 'S3 archive', kind: 's3' },
    context,
  );
  await expect(
    updateEntity(
      pool,
      'DataResource',
      resource.id,
      {
        name: 'Changed',
        kind: 's3',
        host_id: host.id,
        external_keys: externalKeys,
        expected_revision: 1,
      },
      context,
    ),
  ).rejects.toMatchObject({ body: { code: 'EXTERNAL_KEY_CONFLICT' } });
  expect(await getEntity(pool, 'DataResource', resource.id)).toEqual(resource);
  expect((await getRelations(pool, 'Host', host.id)).incoming).toEqual([]);
  expect(
    (await getEntityHistory(pool, 'DataResource', resource.id)).items,
  ).toHaveLength(1);
});

test('Product and Service: organization, ownership inheritance and cycles stay in the catalog graph', async () => {
  const owner = await createEntity(
    pool,
    'Team',
    { name: 'SHOP team' },
    context,
  );
  const override = await createEntity(
    pool,
    'Team',
    { name: 'Platform' },
    context,
  );
  const organization = await createEntity(
    pool,
    'Organization',
    { name: 'Customer' },
    context,
  );
  const product = await createEntity(
    pool,
    'Product',
    {
      name: 'SHOP',
      owner_team_id: owner.id,
      customer_organization_id: organization.id,
    },
    context,
  );
  const first = await createEntity(
    pool,
    'Service',
    { name: 'SHOP API', product_id: product.id },
    context,
  );
  const second = await createEntity(
    pool,
    'Service',
    { name: 'SHOP UI', dependencies: [{ depends_on_service_id: first.id }] },
    context,
  );
  const inherited = (await getRelations(pool, 'Service', first.id))
    .responsibility;
  expect(inherited).toMatchObject({
    owner: { id: owner.id },
    inherited_from: { id: product.id, object_type: 'Product' },
  });
  expect(
    (await getListSummaries(pool, 'Service', [first]))[first.id].responsibility,
  ).toEqual(inherited);
  expect(
    (await getRelations(pool, 'Product', product.id)).incoming,
  ).toMatchObject([{ relation_type: 'part_of', source_id: first.id }]);
  expect(
    (await getRelations(pool, 'Organization', organization.id)).incoming,
  ).toMatchObject([
    { relation_type: 'commissioned_by', source_id: product.id },
  ]);
  expect(
    (
      await listEntities(pool, 'Product', {
        q: 'Customer',
        customer_organization_id: organization.id,
      })
    ).total,
  ).toBe(1);
  expect(
    (await listEntities(pool, 'Service', { q: 'SHOP', product_id: product.id }))
      .total,
  ).toBe(1);

  const edited = await updateEntity(
    pool,
    'Service',
    first.id,
    {
      ...editable('Service', first),
      slug: 'shop-api-v2',
      owner_team_id: override.id,
      dependencies: [
        { depends_on_service_id: second.id, required: true, protocol: 'http' },
      ],
    },
    context,
  );
  expect(edited.id).toBe(first.id);
  const graph = await getRelations(pool, 'Service', edited.id);
  expect(graph.responsibility).toMatchObject({
    owner: { id: override.id },
    inherited_from: null,
  });
  expect(graph.incoming).toContainEqual(
    expect.objectContaining({
      relation_type: 'depends_on',
      source_id: second.id,
    }),
  );
  expect(graph.outgoing).toContainEqual(
    expect.objectContaining({
      relation_type: 'depends_on',
      target_id: second.id,
      required: true,
    }),
  );
  await updateEntity(
    pool,
    'Product',
    product.id,
    { ...editable('Product', product), owner_team_id: override.id },
    context,
  );
  await updateEntity(
    pool,
    'Service',
    first.id,
    { ...editable('Service', edited), owner_team_id: null },
    context,
  );
  expect(
    (await getRelations(pool, 'Service', first.id)).responsibility,
  ).toMatchObject({
    owner: { id: override.id },
    inherited_from: { id: product.id },
  });
  expect(
    (await getRelations(pool, 'Service', second.id)).responsibility,
  ).toEqual({ owner: null, inherited_from: null });
});

test('Service removes archived links, rejects invalid additions and rolls back link changes with audit', async () => {
  const host = await createEntity(
    pool,
    'Host',
    { name: 'Target host' },
    context,
  );
  const resource = await createEntity(
    pool,
    'DataResource',
    { name: 'Target data', kind: 'redis' },
    context,
  );
  const initial = await createEntity(
    pool,
    'Service',
    { name: 'SHOP API', hosts: [{ host_id: host.id }] },
    context,
  );
  await operateEntity(
    pool,
    'Host',
    host.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Host', host.id)).plan_id,
      expected_revision: host.revision,
    },
    context,
  );
  const changed = await getEntity(pool, 'Service', initial.id);
  expect(changed).toMatchObject({ hosts: [], revision: 2 });
  expect((await getRelations(pool, 'Service', initial.id)).outgoing).toEqual(
    [],
  );
  await expect(
    createEntity(
      pool,
      'Service',
      {
        name: 'Another',
        hosts: [{ host_id: host.id }],
      },
      context,
    ),
  ).rejects.toMatchObject({ body: { code: 'INVALID_RELATION' } });
  const changedFields = editable('Service', changed);
  const history = await getEntityHistory(pool, 'Service', initial.id);
  for (const dependencies of [
    [{ depends_on_service_id: initial.id.toUpperCase() }],
    [{ depends_on_service_id: host.id }],
  ]) {
    await expect(
      updateEntity(
        pool,
        'Service',
        initial.id,
        {
          ...changedFields,
          hosts: [],
          data_resources: [{ data_resource_id: resource.id }],
          dependencies,
        },
        context,
      ),
    ).rejects.toMatchObject({ body: { code: 'INVALID_RELATION' } });
  }
  await expect(
    updateEntity(
      pool,
      'Service',
      initial.id,
      {
        ...changedFields,
        hosts: [{ host_id: host.id }, { host_id: host.id.toUpperCase() }],
      },
      context,
    ),
  ).rejects.toMatchObject({ body: { code: 'INVALID_RELATION' } });
  expect(await getEntity(pool, 'Service', initial.id)).toEqual(changed);
  expect(await getEntityHistory(pool, 'Service', initial.id)).toEqual(history);
  expect(await getRelations(pool, 'DataResource', resource.id)).toMatchObject({
    incoming: [],
  });
  const restored = await operateEntity(
    pool,
    'Service',
    initial.id,
    'revert',
    {
      expected_revision: changed.revision,
      target_revision: initial.revision,
    },
    context,
  );
  expect(restored).toMatchObject({
    hosts: [],
    revision: 3,
  });
  expect((await getEntityHistory(pool, 'Host', host.id)).items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ action: 'create', object_id: initial.id }),
      expect.objectContaining({ action: 'update', object_id: initial.id }),
    ]),
  );
});
