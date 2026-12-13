import { afterAll, beforeEach, expect, test } from 'vitest';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { createEntity, previewArchive } from '@/server/domain/catalog';
import {
  createHosting,
  getHosting,
  getHostingHistory,
  listChanges,
  listHostings,
  operateHosting,
  updateHosting,
} from '@/server/domain/hostings';
import { seed } from '@/server/seed';
import { clearCatalog, testEditor } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');
let context: { origin: 'mcp'; actor_user_id: string; actor_label: string };
const base = {
  name: 'YC SHOP',
  hosting_kind: 'cloud-rental',
  provider: 'yandex-cloud',
};
const editable = (account: Awaited<ReturnType<typeof createHosting>>) => ({
  name: account.name,
  slug: account.slug,
  hosting_kind: account.hosting_kind,
  provider: account.provider,
  hosting_identifier: account.hosting_identifier,
  organization_id: account.organization_id,
  description: account.description,
  lifecycle: account.lifecycle,
  criticality: account.criticality,
  links: account.links,
  external_keys: account.external_keys,
  expected_revision: account.revision,
});
beforeEach(async () => {
  await applyMigrations(pool);
  await clearCatalog(pool);
  context = { ...(await testEditor(pool)), origin: 'mcp' };
});
afterAll(async () => {
  await pool.end();
});

test('hosting kind accepts only cloud rental and owned infrastructure', async () => {
  for (const hosting_kind of [undefined, null, 'colocation']) {
    await expect(
      createHosting(pool, { ...base, hosting_kind }, context),
    ).rejects.toMatchObject({ name: 'ZodError' });
  }
  const cloud = await createHosting(pool, base, context);
  expect(cloud.hosting_kind).toBe('cloud-rental');

  const own = await updateHosting(
    pool,
    cloud.id,
    { ...editable(cloud), hosting_kind: 'owned', provider: 'Собственный ЦОД' },
    context,
  );
  expect(own.hosting_kind).toBe('owned');
  const unchanged = await updateHosting(
    pool,
    own.id,
    { ...editable(own), hosting_kind: undefined },
    context,
  );
  expect(unchanged.hosting_kind).toBe('owned');
});

test('CRUD keeps UUID, slug, all fields, external keys and hosting isolation', async () => {
  const owner = await createEntity(
    pool,
    'Organization',
    { name: 'Mantera' },
    context,
  );
  const newOwner = await createEntity(
    pool,
    'Organization',
    { name: 'New owner' },
    context,
  );
  const first = await createHosting(
    pool,
    {
      ...base,
      hosting_identifier: 'cloud-shop',
      organization_id: owner.id,
      links: [{ title: 'Консоль', url: 'https://console.yandex.cloud' }],
      external_keys: [{ key: 'yc-prod:cloud/cloud-one' }],
    },
    context,
  );
  const second = await createHosting(
    pool,
    { ...base, name: 'YC Other' },
    context,
  );
  const changed = await updateHosting(
    pool,
    first.id,
    {
      ...editable(first),
      name: 'Новое название',
      description: 'Описание',
      criticality: 'high',
      hosting_identifier: 'shop@example.com',
      organization_id: newOwner.id,
    },
    { origin: 'import' },
  );
  expect(await getHosting(pool, first.id)).toMatchObject({
    hosting_identifier: 'shop@example.com',
    organization_id: newOwner.id,
  });
  expect(second).toMatchObject({
    hosting_identifier: null,
    organization_id: null,
  });
  expect(changed.id).toBe(first.id);
  expect(changed.slug).toBe('yc-shop');
  expect(changed.external_keys).toEqual(first.external_keys);
  const view = await pool.query(
    'SELECT object_type, search_text FROM catalog_objects WHERE id=$1',
    [first.id],
  );
  expect(view.rows[0]).toMatchObject({
    object_type: 'Hosting',
    search_text: expect.stringContaining('cloud-one'),
  });
  expect(
    (await pool.query('SELECT source_id,target_id FROM graph_edges')).rows,
  ).toEqual([{ source_id: first.id, target_id: newOwner.id }]);
  expect(await getHosting(pool, second.id)).toEqual(second);
  const firstPage = await listHostings(pool, { page_size: 1 });
  const secondPage = await listHostings(pool, { page_size: 1, page: 2 });
  expect(firstPage.total).toBe(2);
  expect(firstPage.items).toHaveLength(1);
  expect(secondPage.items).toHaveLength(1);
  expect(secondPage.items[0].id).not.toBe(firstPage.items[0].id);
  expect((await getHostingHistory(pool, first.id)).items[0]).toMatchObject({
    origin: 'import',
    actor_kind: 'system',
    revision: 2,
    changed_fields: expect.arrayContaining([
      'name',
      'description',
      'criticality',
      'hosting_identifier',
      'organization_id',
    ]),
  });
});

test('strict validation rejects invalid provider, secrets in URLs, retired tags, unknown keys and invalid external keys without writes', async () => {
  for (const invalid of [
    { provider: '   ' },
    { hosting_identifier: 'x'.repeat(501) },
    { billing_entity: 'Retired field' },
    { organization_id: 123 },
    { external_keys: [{ key: '  ' }] },
    { external_keys: [{ key: 'vm\n84721' }] },
    { external_keys: [{ key: 'vm\0' }] },
    { external_keys: [{ key: 'я'.repeat(1201) }] },
    { owner_team_id: 'anything' },
    { revision: 3 },
    { actor_kind: 'system' },
    { tags: ['same', 'same'] },
    { links: [{ title: 'x', url: 'https://user:pass@example.com' }] },
    { links: [{ title: 'x', url: 'javascript:alert(1)' }] },
    {
      external_keys: [
        {
          system: 'kubernetes',
          kind: 'Deployment',
          scope: 'missing-namespace',
          external_id: 'x',
        },
      ],
    },
    {
      external_keys: [{ key: 'new-cloud:app/x', url: 'javascript:alert(1)' }],
    },
  ])
    await expect(
      createHosting(pool, { ...base, ...invalid }, context),
    ).rejects.toThrow();
  expect((await listHostings(pool)).total).toBe(0);
  expect((await listChanges(pool)).items).toEqual([]);
  const account = await createHosting(
    pool,
    { name: 'Площадка', hosting_kind: 'cloud-rental', provider: 'other' },
    context,
  );
  expect(account.slug).toBe('ploshchadka');
});

test('slug and external key conflicts include owner, archive retains uniqueness', async () => {
  const account = await createHosting(
    pool,
    {
      ...base,
      external_keys: [{ key: 'selectel:account/123' }],
    },
    context,
  );
  await expect(createHosting(pool, base, context)).rejects.toMatchObject({
    status: 409,
    body: { code: 'SLUG_CONFLICT', existing: { id: account.id } },
  });
  await expect(
    createHosting(
      pool,
      {
        ...base,
        name: 'Another',
        external_keys: [{ key: 'selectel:account/123' }],
      },
      context,
    ),
  ).rejects.toMatchObject({
    status: 409,
    body: { code: 'EXTERNAL_KEY_CONFLICT', existing: { id: account.id } },
  });
  const other = await createHosting(
    pool,
    { name: 'Other account', hosting_kind: 'cloud-rental', provider: 'other' },
    context,
  );
  await expect(
    updateHosting(
      pool,
      other.id,
      {
        ...editable(other),
        external_keys: [{ key: 'selectel:account/123' }],
      },
      context,
    ),
  ).rejects.toMatchObject({
    status: 409,
    body: { code: 'EXTERNAL_KEY_CONFLICT', existing: { id: account.id } },
  });
  expect(await getHosting(pool, other.id)).toEqual(other);
  await operateHosting(
    pool,
    account.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Hosting', account.id)).plan_id,
      expected_revision: 1,
    },
    context,
  );
  await expect(createHosting(pool, base, context)).rejects.toMatchObject({
    body: { code: 'SLUG_CONFLICT', message: expect.stringContaining('архив') },
  });
  expect((await listHostings(pool)).items).toEqual([other]);
  expect(
    (await listHostings(pool, { archive: 'archived' })).items.map(
      (item) => item.id,
    ),
  ).toEqual([account.id]);
  const all = await listHostings(pool, { archive: 'all' });
  expect(all.total).toBe(2);
  expect(all.items.find((item) => item.id === account.id)).toMatchObject({
    archived_at: expect.any(String),
  });
  expect(
    all.items.find((item) => item.id === other.id)?.archived_at,
  ).toBeNull();
});

test('concurrent updates allow one writer and return the current version to the other', async () => {
  const account = await createHosting(pool, base, context);
  const results = await Promise.allSettled(
    ['One', 'Two'].map((name) =>
      updateHosting(pool, account.id, { ...editable(account), name }, context),
    ),
  );
  expect(
    results.filter((result) => result.status === 'fulfilled'),
  ).toHaveLength(1);
  expect(results.find((result) => result.status === 'rejected')).toMatchObject({
    reason: {
      status: 409,
      body: { code: 'REVISION_CONFLICT', current: { revision: 2 } },
    },
  });
  expect((await getHostingHistory(pool, account.id)).items).toHaveLength(2);
});

test('archive, restore and revert append history with correct snapshots, filters and cursor', async () => {
  const account = await createHosting(pool, base, {
    origin: 'import',
    actor_label: 'seed',
  });
  const changed = await updateHosting(
    pool,
    account.id,
    {
      ...editable(account),
      name: 'Changed',
      external_keys: [{ key: 'timeweb:42' }],
    },
    context,
  );
  const archived = await operateHosting(
    pool,
    account.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Hosting', account.id)).plan_id,
      expected_revision: changed.revision,
    },
    context,
  );
  expect(archived.archived_at).not.toBeNull();
  const restored = await operateHosting(
    pool,
    account.id,
    'restore',
    { expected_revision: archived.revision },
    context,
  );
  expect(restored.archived_at).toBeNull();
  const reverted = await operateHosting(
    pool,
    account.id,
    'revert',
    {
      expected_revision: restored.revision,
      target_revision: 1,
      comment: 'Вернуть',
    },
    { origin: 'import' },
  );
  expect(reverted).toMatchObject({
    name: account.name,
    revision: 5,
    external_keys: [],
  });
  const history = await getHostingHistory(pool, account.id, { limit: 2 });
  expect(history.items.map((event) => event.action)).toEqual([
    'revert',
    'restore',
  ]);
  expect(history.items[0]).toMatchObject({
    reverted_to_revision: 1,
    before: { revision: 4 },
    after: { revision: 5 },
  });
  expect(
    (
      await getHostingHistory(pool, account.id, {
        cursor: history.next_cursor,
        limit: 10,
      })
    ).items,
  ).toHaveLength(3);
  expect(
    (
      await listChanges(pool, {
        origin: 'import',
        actor_label: 'seed',
        object_id: account.id,
        action: 'create',
      })
    ).items[0],
  ).toMatchObject({ actor_kind: 'system', revision: 1, before: null });
  expect(
    (
      await listChanges(pool, {
        from: '2000-01-01T00:00:00Z',
        to: '2001-01-01T00:00:00Z',
      })
    ).items,
  ).toHaveLength(0);
  await expect(
    operateHosting(
      pool,
      account.id,
      'revert',
      { expected_revision: 5, target_revision: 99 },
      context,
    ),
  ).rejects.toMatchObject({ status: 404 });
});

test('audit failure rolls back account and external key changes', async () => {
  const account = await createHosting(pool, base, context);
  await pool.query(
    "CREATE FUNCTION reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test audit failure'; END $$",
  );
  await pool.query(
    'CREATE TRIGGER reject_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION reject_audit()',
  );
  try {
    await expect(
      updateHosting(
        pool,
        account.id,
        {
          ...editable(account),
          name: 'Lost',
          external_keys: [{ key: 'custom-prod:rollback' }],
        },
        context,
      ),
    ).rejects.toThrow();
    expect(await getHosting(pool, account.id)).toEqual(account);
    expect((await getHostingHistory(pool, account.id)).items).toHaveLength(1);
  } finally {
    await pool.query('DROP TRIGGER reject_audit ON audit_events');
    await pool.query('DROP FUNCTION reject_audit()');
  }
});

test('seed is idempotent and preserves manual changes', async () => {
  await seed(pool);
  const first = (await listHostings(pool)).items[0];
  await updateHosting(
    pool,
    first.id,
    { ...editable(first), description: 'Ручная правка' },
    context,
  );
  const before = await listHostings(pool);
  await seed(pool);
  expect(await listHostings(pool)).toEqual(before);
  expect(
    (await listChanges(pool, { origin: 'import' })).items.every(
      (event) => event.actor_label === 'seed',
    ),
  ).toBe(true);
});

test('account list rejects removed filter parameters', async () => {
  for (const input of [{ provider: 'yandex-cloud' }, { archived: 'all' }]) {
    await expect(listHostings(pool, input)).rejects.toThrow();
  }
});

test('account details can be cleared and restored from history', async () => {
  const account = await createHosting(pool, base, context);
  const owner = await createEntity(
    pool,
    'Organization',
    { name: 'Hotel' },
    context,
  );
  const changed = await updateHosting(
    pool,
    account.id,
    {
      ...editable(account),
      hosting_identifier: '  cloud-123  ',
      organization_id: owner.id,
    },
    context,
  );
  expect(changed).toMatchObject({
    hosting_identifier: 'cloud-123',
    organization_id: owner.id,
  });
  const cleared = await updateHosting(
    pool,
    account.id,
    { ...editable(changed), hosting_identifier: null, organization_id: null },
    context,
  );
  expect(cleared).toMatchObject({
    hosting_identifier: null,
    organization_id: null,
  });
  const restored = await operateHosting(
    pool,
    account.id,
    'revert',
    { expected_revision: cleared.revision, target_revision: changed.revision },
    context,
  );
  expect(restored).toMatchObject({
    hosting_identifier: changed.hosting_identifier,
    organization_id: changed.organization_id,
  });
  const reverted = await operateHosting(
    pool,
    account.id,
    'revert',
    { expected_revision: restored.revision, target_revision: 1 },
    context,
  );
  expect(reverted).toMatchObject({
    hosting_identifier: null,
    organization_id: null,
  });
  expect((await getHostingHistory(pool, account.id)).items).toHaveLength(5);
});

test('provider is free text, retired operator fields are rejected without writes', async () => {
  const account = await createHosting(
    pool,
    { ...base, provider: '  Новый провайдер  ' },
    context,
  );
  expect(account.provider).toBe('Новый провайдер');
  for (const invalid of [
    { provider: '' },
    { provider: 'x'.repeat(201) },
    { operator_team_id: null },
  ]) {
    await expect(
      createHosting(pool, { ...base, ...invalid }, context),
    ).rejects.toThrow();
  }
  expect((await listHostings(pool)).total).toBe(1);
});
