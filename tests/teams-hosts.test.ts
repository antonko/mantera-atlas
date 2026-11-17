import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createEntity,
  getEntity,
  getEntityHistory,
  getListSummaries,
  getRelations,
  listChanges,
  listEntities,
  operateEntity,
  updateEntity,
} from '@/server/domain/catalog';
import {
  type Entity,
  entityFieldsSchemas,
  hostSchema,
  type ObjectType,
} from '@/server/domain/catalog-schema';
import { seed } from '@/server/seed';

const pool = createPool('TEST_DATABASE_URL');
const context = { origin: 'web' as const };
function editable(type: ObjectType, entity: Entity) {
  return {
    ...Object.fromEntries(
      Object.entries(entity).filter(
        ([key]) => key in entityFieldsSchemas[type].shape,
      ),
    ),
    ...(type !== 'Team' && {
      external_bindings: entity.external_bindings.map(
        ({ id: _id, ...value }) => value,
      ),
    }),
    expected_revision: entity.revision,
  };
}
beforeEach(async () => {
  await applyMigrations(pool);
  await pool.query(
    'TRUNCATE hosts,cloud_accounts,teams,external_bindings,audit_events RESTART IDENTITY',
  );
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
      { expected_revision: 2 },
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
        cloud_scope: 'Production',
      },
      context,
    ),
  );
  expect(host.ip_addresses).toEqual(['10.0.0.1', '2001:db8::1']);
  expect(host.stack.map((item) => item.name)).toEqual(['ubuntu', 'docker']);
});

test('combined filters are applied before pagination; literals, contact, hostname, IP, stack and bindings are searchable', async () => {
  const owner = await createEntity(
    pool,
    'Team',
    { name: 'DevOps', contact: 'ops@example.com' },
    context,
  );
  const account = await createEntity(
    pool,
    'CloudAccount',
    { name: 'Account', provider: 'other' },
    context,
  );
  for (let index = 0; index < 3; index++)
    await createEntity(
      pool,
      'Host',
      {
        name: `Node ${index}`,
        kind: 'vm',
        hostname: `node-${index}`,
        criticality: 'high',
        owner_team_id: owner.id,
        cloud_account_id: account.id,
        ip_addresses: [`10.0.0.${index + 1}`],
        stack: [{ name: 'ubuntu', version: '24.04' }],
        external_bindings: [
          { system: 'other', external_id: `node-id-${index}` },
        ],
      },
      context,
    );
  const filter = {
    q: 'ubuntu 24.04',
    kind: 'vm',
    criticality: 'high',
    lifecycle: 'active',
    owner_team_id: owner.id,
    cloud_account_id: account.id,
    page_size: 1,
  };
  const first = await listEntities(pool, 'Host', filter);
  const second = await listEntities(pool, 'Host', { ...filter, page: 2 });
  expect(first.total).toBe(3);
  expect(first.items).toHaveLength(1);
  expect(second.items[0].id).not.toBe(first.items[0].id);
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
    { expected_revision: 1 },
    context,
  );
  expect(
    (await listEntities(pool, 'Host', { archive: 'archived' })).items.map(
      (item) => item.id,
    ),
  ).toEqual([archive.id]);
  expect((await listEntities(pool, 'Host', { archive: 'active' })).total).toBe(
    2,
  );
  await expect(listEntities(pool, 'Team', { kind: 'vm' })).rejects.toThrow();
});

test('relations, inherited responsibility, related audit, archive restrictions, revert and FK integrity', async () => {
  let team = await createEntity(pool, 'Team', { name: 'Owner' }, context);
  const operator = await createEntity(
    pool,
    'Team',
    { name: 'Operator' },
    context,
  );
  const account = await createEntity(
    pool,
    'CloudAccount',
    {
      name: 'Cloud',
      provider: 'other',
      owner_team_id: team.id,
      operator_team_id: operator.id,
    },
    context,
  );
  let host = await createEntity(
    pool,
    'Host',
    { name: 'Node', cloud_account_id: account.id },
    context,
  );
  expect(
    (await getRelations(pool, 'Host', host.id)).responsibility,
  ).toMatchObject({
    owner: { id: team.id },
    operator: { id: operator.id },
    inherited_from: { id: account.id },
  });
  host = await updateEntity(
    pool,
    'Host',
    host.id,
    { ...editable('Host', host), owner_team_id: operator.id },
    context,
  );
  expect(
    (await getRelations(pool, 'Host', host.id)).responsibility,
  ).toMatchObject({
    owner: { id: operator.id },
    operator: { id: operator.id },
    inherited_from: null,
  });
  host = await updateEntity(
    pool,
    'Host',
    host.id,
    { ...editable('Host', host), owner_team_id: team.id },
    context,
  );
  const related = (await getEntityHistory(pool, 'Team', team.id)).items;
  expect(
    related.some(
      (event) =>
        event.object_id === host.id &&
        event.related_object_ids.includes(team.id),
    ),
  ).toBe(true);
  expect(
    (await getRelations(pool, 'CloudAccount', account.id)).incoming,
  ).toHaveLength(1);
  expect((await getRelations(pool, 'Team', team.id)).incoming).toHaveLength(2);
  team = await operateEntity(
    pool,
    'Team',
    team.id,
    'archive',
    { expected_revision: team.revision },
    context,
  );
  expect((await getRelations(pool, 'Team', team.id)).incoming).toHaveLength(2);
  host = await updateEntity(
    pool,
    'Host',
    host.id,
    { ...editable('Host', host), description: 'Существующая связь сохранена' },
    context,
  );
  await expect(
    createEntity(
      pool,
      'Host',
      { name: 'New', owner_team_id: team.id },
      context,
    ),
  ).rejects.toMatchObject({ body: { code: 'INVALID_RELATION' } });
  host = await updateEntity(
    pool,
    'Host',
    host.id,
    { ...editable('Host', host), owner_team_id: null },
    context,
  );
  await expect(
    operateEntity(
      pool,
      'Host',
      host.id,
      'revert',
      { expected_revision: host.revision, target_revision: 3 },
      context,
    ),
  ).rejects.toMatchObject({ body: { code: 'INVALID_RELATION' } });
  await expect(
    pool.query('DELETE FROM teams WHERE id=$1', [team.id]),
  ).rejects.toMatchObject({ code: '23001' });
  expect((await getEntity(pool, 'Host', host.id)).revision).toBe(host.revision);
  const rows = await pool.query(
    'SELECT object_type FROM catalog_objects ORDER BY object_type',
  );
  expect(rows.rows.map((row) => row.object_type)).toEqual([
    'CloudAccount',
    'Host',
    'Team',
    'Team',
  ]);
});

test('binding identity is global across types and failed audit rolls back the entire aggregate', async () => {
  const binding = { system: 'other', kind: 'vm', external_id: 'global-id' };
  const account = await createEntity(
    pool,
    'CloudAccount',
    { name: 'Account', provider: 'other', external_bindings: [binding] },
    context,
  );
  await expect(
    createEntity(
      pool,
      'Host',
      { name: 'Other', external_bindings: [binding] },
      context,
    ),
  ).rejects.toMatchObject({
    body: {
      code: 'BINDING_CONFLICT',
      existing: { id: account.id, object_type: 'CloudAccount' },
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
        'CloudAccount',
        account.id,
        { ...editable('CloudAccount', account), name: 'Must rollback' },
        context,
      ),
    ).rejects.toThrow();
  } finally {
    await pool.query('DROP TRIGGER reject_catalog_audit ON audit_events');
    await pool.query('DROP FUNCTION reject_catalog_audit()');
  }
  expect(await getEntity(pool, 'CloudAccount', account.id)).toEqual(account);
  expect(
    (await getEntityHistory(pool, 'CloudAccount', account.id)).items,
  ).toHaveLength(1);
});

test('Team rejects bindings and preserves legacy records through edits and revert', async () => {
  const team = await createEntity(
    pool,
    'Team',
    { name: 'Legacy team' },
    context,
  );
  await pool.query(
    "INSERT INTO external_bindings (object_type,object_id,system,external_id) VALUES ('Team',$1,'other','legacy-team')",
    [team.id],
  );
  const original = await getEntity(pool, 'Team', team.id);
  await expect(
    updateEntity(
      pool,
      'Team',
      team.id,
      {
        ...editable('Team', original),
        external_bindings: [{ system: 'other', external_id: 'new-team' }],
      },
      context,
    ),
  ).rejects.toThrow();
  const changed = await updateEntity(
    pool,
    'Team',
    team.id,
    {
      ...editable('Team', original),
      contact: 'ops@example.com',
    },
    context,
  );
  const archived = await operateEntity(
    pool,
    'Team',
    team.id,
    'archive',
    {
      expected_revision: changed.revision,
    },
    context,
  );
  const reverted = await operateEntity(
    pool,
    'Team',
    team.id,
    'revert',
    {
      expected_revision: archived.revision,
      target_revision: 1,
    },
    context,
  );
  expect(reverted.external_bindings).toEqual(original.external_bindings);
  expect((await getEntityHistory(pool, 'Team', team.id)).items).toHaveLength(4);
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

test('seed preserves manually edited hosts and teams on repeat', async () => {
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
  const before = await listChanges(pool, { limit: 100 });
  await seed(pool);
  expect(await listChanges(pool, { limit: 100 })).toEqual(before);
  expect((await listEntities(pool, 'Host')).total).toBe(180);
  expect((await listEntities(pool, 'Team')).total).toBe(2);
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
  for (const type of ['Team', 'CloudAccount'] as const)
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
  for (const type of ['CloudAccount', 'Team', 'Host'] as const) {
    const input = {
      name: 'Without labels',
      ...(type === 'CloudAccount' ? { provider: 'other' } : {}),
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
  const operator = await createEntity(
    pool,
    'Team',
    { name: 'Эксплуатант' },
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
    'CloudAccount',
    {
      name: 'Облако',
      provider: 'yandex-cloud',
      owner_team_id: owner.id,
      operator_team_id: operator.id,
    },
    context,
  );
  const hosts = [];
  for (const [index, fields] of [
    {},
    { owner_team_id: owner.id },
    { operator_team_id: operator.id },
    { owner_team_id: owner.id, operator_team_id: owner.id },
  ].entries()) {
    hosts.push(
      await createEntity(
        pool,
        'Host',
        {
          name: `Сервер ${index}`,
          cloud_account_id: account.id,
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
    { expected_revision: 1 },
    context,
  );
  await operateEntity(
    pool,
    'Team',
    owner.id,
    'archive',
    { expected_revision: 1 },
    context,
  );
  for (const [type, items] of [
    ['Host', [...hosts, unassigned]],
    ['CloudAccount', [account]],
    ['Team', [owner, operator, empty]],
  ] as const) {
    const summaries = await getListSummaries(pool, type, [...items]);
    expect(Object.keys(summaries)).toEqual(items.map((item) => item.id));
    for (const item of items) {
      const detail = await getRelations(pool, type, item.id);
      expect(summaries[item.id].relations).toBe(
        detail.incoming.length + detail.outgoing.length,
      );
      expect(summaries[item.id].responsibility).toEqual(detail.responsibility);
    }
    if (type === 'CloudAccount') expect(summaries[account.id].hosts).toBe(4);
    if (type === 'Team') expect(summaries[empty.id].relations).toBe(0);
  }
  const page = await getListSummaries(pool, 'Host', [hosts[0]]);
  expect(Object.keys(page)).toEqual([hosts[0].id]);
  expect(page[hosts[0].id].responsibility.owner?.archived_at).toBeTruthy();
  expect(await getListSummaries(pool, 'Host', [])).toEqual({});
});
