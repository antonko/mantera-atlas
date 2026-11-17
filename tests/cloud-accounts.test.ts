import { afterAll, beforeEach, expect, test } from 'vitest';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createCloudAccount,
  getCloudAccount,
  getCloudAccountHistory,
  listChanges,
  listCloudAccounts,
  operateCloudAccount,
  updateCloudAccount,
} from '@/server/domain/cloud-accounts';
import { seed } from '@/server/seed';

const pool = createPool('TEST_DATABASE_URL');
const context = { origin: 'mcp' as const };
const base = { name: 'YC SHOP', provider: 'yandex-cloud' };
const editable = (account: Awaited<ReturnType<typeof createCloudAccount>>) => ({
  name: account.name,
  slug: account.slug,
  provider: account.provider,
  account_identifier: account.account_identifier,
  billing_entity: account.billing_entity,
  description: account.description,
  lifecycle: account.lifecycle,
  criticality: account.criticality,
  tags: account.tags,
  links: account.links,
  external_bindings: account.external_bindings.map(
    ({ id: _id, ...binding }) => binding,
  ),
  expected_revision: account.revision,
});
beforeEach(async () => {
  await applyMigrations(pool);
  await pool.query(
    'TRUNCATE hosts, teams, cloud_accounts, external_bindings, audit_events RESTART IDENTITY',
  );
});
afterAll(async () => {
  await pool.end();
});

test('CRUD keeps UUID, slug, all fields, binding identity and account isolation', async () => {
  const first = await createCloudAccount(
    pool,
    {
      ...base,
      account_identifier: 'cloud-shop',
      billing_entity: 'ООО «Мантера»',
      tags: ['production'],
      links: [{ title: 'Консоль', url: 'https://console.yandex.cloud' }],
      external_bindings: [
        { system: 'yandex-cloud', kind: 'cloud', external_id: 'cloud-one' },
      ],
    },
    context,
  );
  const second = await createCloudAccount(
    pool,
    { ...base, name: 'YC Other' },
    context,
  );
  const changed = await updateCloudAccount(
    pool,
    first.id,
    {
      ...editable(first),
      name: 'Новое название',
      description: 'Описание',
      criticality: 'high',
      account_identifier: 'shop@example.com',
      billing_entity: 'ООО «Новый плательщик»',
    },
    { origin: 'web' },
  );
  expect(await getCloudAccount(pool, first.id)).toMatchObject({
    account_identifier: 'shop@example.com',
    billing_entity: 'ООО «Новый плательщик»',
  });
  expect(second).toMatchObject({
    account_identifier: null,
    billing_entity: null,
  });
  expect(changed.id).toBe(first.id);
  expect(changed.slug).toBe('yc-shop');
  expect(changed.external_bindings).toEqual(first.external_bindings);
  const view = await pool.query(
    'SELECT object_type, search_text FROM catalog_objects WHERE id=$1',
    [first.id],
  );
  expect(view.rows[0]).toMatchObject({
    object_type: 'CloudAccount',
    search_text: expect.stringContaining('cloud-one'),
  });
  expect((await pool.query('SELECT * FROM graph_edges')).rows).toEqual([]);
  expect(await getCloudAccount(pool, second.id)).toEqual(second);
  const firstPage = await listCloudAccounts(pool, { page_size: 1 });
  const secondPage = await listCloudAccounts(pool, { page_size: 1, page: 2 });
  expect(firstPage.total).toBe(2);
  expect(firstPage.items).toHaveLength(1);
  expect(secondPage.items).toHaveLength(1);
  expect(secondPage.items[0].id).not.toBe(firstPage.items[0].id);
  expect((await getCloudAccountHistory(pool, first.id)).items[0]).toMatchObject(
    {
      origin: 'web',
      actor_kind: 'anonymous',
      revision: 2,
      changed_fields: expect.arrayContaining([
        'name',
        'description',
        'criticality',
        'account_identifier',
        'billing_entity',
      ]),
    },
  );
});

test('strict validation rejects invalid provider, secrets in URLs, duplicate tags, unknown keys and invalid bindings without writes', async () => {
  for (const invalid of [
    { provider: 'aws' },
    { account_identifier: 'x'.repeat(501) },
    { billing_entity: 123 },
    {
      external_bindings: [
        { system: 'yandex-cloud', external_id: 'x', scope: '   ' },
      ],
    },
    { owner_team_id: 'anything' },
    { revision: 3 },
    { actor_kind: 'system' },
    { tags: ['same', 'same'] },
    { links: [{ title: 'x', url: 'https://user:pass@example.com' }] },
    { links: [{ title: 'x', url: 'javascript:alert(1)' }] },
    {
      external_bindings: [
        {
          system: 'kubernetes',
          kind: 'Deployment',
          scope: 'missing-namespace',
          external_id: 'x',
        },
      ],
    },
    {
      external_bindings: [
        { system: 'argocd', kind: 'vm', scope: 'main', external_id: 'x' },
      ],
    },
  ])
    await expect(
      createCloudAccount(pool, { ...base, ...invalid }, context),
    ).rejects.toThrow();
  expect((await listCloudAccounts(pool)).total).toBe(0);
  expect((await listChanges(pool)).items).toEqual([]);
  const account = await createCloudAccount(
    pool,
    { name: 'Облачный аккаунт', provider: 'other' },
    context,
  );
  expect(account.slug).toBe('oblachnyy-akkaunt');
});

test('slug and binding conflicts include owner, archive retains uniqueness', async () => {
  const account = await createCloudAccount(
    pool,
    {
      ...base,
      external_bindings: [
        { system: 'selectel', kind: 'account', external_id: '123' },
      ],
    },
    context,
  );
  await expect(createCloudAccount(pool, base, context)).rejects.toMatchObject({
    status: 409,
    body: { code: 'SLUG_CONFLICT', existing: { id: account.id } },
  });
  await expect(
    createCloudAccount(
      pool,
      {
        ...base,
        name: 'Another',
        external_bindings: [
          { system: 'selectel', kind: 'account', external_id: '123' },
        ],
      },
      context,
    ),
  ).rejects.toMatchObject({
    status: 409,
    body: { code: 'BINDING_CONFLICT', existing: { id: account.id } },
  });
  const other = await createCloudAccount(
    pool,
    { name: 'Other account', provider: 'other' },
    context,
  );
  await expect(
    updateCloudAccount(
      pool,
      other.id,
      {
        ...editable(other),
        external_bindings: [
          { system: 'selectel', kind: 'account', external_id: '123' },
        ],
      },
      context,
    ),
  ).rejects.toMatchObject({
    status: 409,
    body: { code: 'BINDING_CONFLICT', existing: { id: account.id } },
  });
  expect(await getCloudAccount(pool, other.id)).toEqual(other);
  await operateCloudAccount(
    pool,
    account.id,
    'archive',
    { expected_revision: 1 },
    context,
  );
  await expect(createCloudAccount(pool, base, context)).rejects.toMatchObject({
    body: { code: 'SLUG_CONFLICT', message: expect.stringContaining('архив') },
  });
  const all = await listCloudAccounts(pool);
  expect(all.total).toBe(2);
  expect(all.items.find((item) => item.id === account.id)).toMatchObject({
    archived_at: expect.any(String),
  });
  expect(
    all.items.find((item) => item.id === other.id)?.archived_at,
  ).toBeNull();
});

test('concurrent updates allow one writer and return the current version to the other', async () => {
  const account = await createCloudAccount(pool, base, context);
  const results = await Promise.allSettled(
    ['One', 'Two'].map((name) =>
      updateCloudAccount(
        pool,
        account.id,
        { ...editable(account), name },
        context,
      ),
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
  expect((await getCloudAccountHistory(pool, account.id)).items).toHaveLength(
    2,
  );
});

test('archive, restore and revert append history with correct snapshots, filters and cursor', async () => {
  const account = await createCloudAccount(pool, base, {
    origin: 'import',
    actor_label: 'seed',
  });
  const changed = await updateCloudAccount(
    pool,
    account.id,
    {
      ...editable(account),
      name: 'Changed',
      external_bindings: [{ system: 'timeweb', external_id: '42' }],
    },
    context,
  );
  const archived = await operateCloudAccount(
    pool,
    account.id,
    'archive',
    { expected_revision: changed.revision },
    context,
  );
  expect(archived.archived_at).not.toBeNull();
  const restored = await operateCloudAccount(
    pool,
    account.id,
    'restore',
    { expected_revision: archived.revision },
    context,
  );
  expect(restored.archived_at).toBeNull();
  const reverted = await operateCloudAccount(
    pool,
    account.id,
    'revert',
    {
      expected_revision: restored.revision,
      target_revision: 1,
      comment: 'Вернуть',
    },
    { origin: 'web' },
  );
  expect(reverted).toMatchObject({
    name: account.name,
    revision: 5,
    external_bindings: [],
  });
  const history = await getCloudAccountHistory(pool, account.id, { limit: 2 });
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
      await getCloudAccountHistory(pool, account.id, {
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
    operateCloudAccount(
      pool,
      account.id,
      'revert',
      { expected_revision: 5, target_revision: 99 },
      context,
    ),
  ).rejects.toMatchObject({ status: 404 });
});

test('audit failure rolls back account and binding changes', async () => {
  const account = await createCloudAccount(pool, base, context);
  await pool.query(
    "CREATE FUNCTION reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test audit failure'; END $$",
  );
  await pool.query(
    'CREATE TRIGGER reject_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION reject_audit()',
  );
  try {
    await expect(
      updateCloudAccount(
        pool,
        account.id,
        {
          ...editable(account),
          name: 'Lost',
          external_bindings: [{ system: 'other', external_id: 'rollback' }],
        },
        context,
      ),
    ).rejects.toThrow();
    expect(await getCloudAccount(pool, account.id)).toEqual(account);
    expect((await getCloudAccountHistory(pool, account.id)).items).toHaveLength(
      1,
    );
  } finally {
    await pool.query('DROP TRIGGER reject_audit ON audit_events');
    await pool.query('DROP FUNCTION reject_audit()');
  }
});

test('seed is idempotent and preserves manual changes', async () => {
  await seed(pool);
  const first = (await listCloudAccounts(pool)).items[0];
  await updateCloudAccount(
    pool,
    first.id,
    { ...editable(first), description: 'Ручная правка' },
    context,
  );
  const before = await listCloudAccounts(pool);
  await seed(pool);
  expect(await listCloudAccounts(pool)).toEqual(before);
  expect(
    (await listChanges(pool, { origin: 'import' })).items.every(
      (event) => event.actor_label === 'seed',
    ),
  ).toBe(true);
});

test('account list rejects removed search and filter parameters', async () => {
  for (const input of [
    { q: 'YC' },
    { provider: 'yandex-cloud' },
    { archived: 'all' },
  ]) {
    await expect(listCloudAccounts(pool, input)).rejects.toThrow();
  }
});

test('account details clear and revert to snapshots created before the new fields', async () => {
  const account = await createCloudAccount(pool, base, context);
  // Снимок прежнего формата: новые поля отсутствуют до миграции.
  await pool.query(
    "UPDATE audit_events SET after = after - 'account_identifier' - 'billing_entity' WHERE object_id=$1",
    [account.id],
  );
  const changed = await updateCloudAccount(
    pool,
    account.id,
    {
      ...editable(account),
      account_identifier: '  cloud-123  ',
      billing_entity: '  ООО «Плательщик»  ',
    },
    context,
  );
  expect(changed).toMatchObject({
    account_identifier: 'cloud-123',
    billing_entity: 'ООО «Плательщик»',
  });
  const cleared = await updateCloudAccount(
    pool,
    account.id,
    { ...editable(changed), account_identifier: null, billing_entity: null },
    context,
  );
  expect(cleared).toMatchObject({
    account_identifier: null,
    billing_entity: null,
  });
  const restored = await operateCloudAccount(
    pool,
    account.id,
    'revert',
    { expected_revision: cleared.revision, target_revision: changed.revision },
    context,
  );
  expect(restored).toMatchObject({
    account_identifier: changed.account_identifier,
    billing_entity: changed.billing_entity,
  });
  const reverted = await operateCloudAccount(
    pool,
    account.id,
    'revert',
    { expected_revision: restored.revision, target_revision: 1 },
    context,
  );
  expect(reverted).toMatchObject({
    account_identifier: null,
    billing_entity: null,
  });
  expect((await getCloudAccountHistory(pool, account.id)).items).toHaveLength(
    5,
  );
});

test('tags trim edge whitespace and reject invalid values and normalized duplicates', async () => {
  const account = await createCloudAccount(
    pool,
    { ...base, tags: [' production ', '\tplatform\n'] },
    context,
  );
  expect(account.tags).toEqual(['production', 'platform']);
  const changed = await updateCloudAccount(
    pool,
    account.id,
    { ...editable(account), tags: [' new-tag '] },
    context,
  );
  expect((await getCloudAccount(pool, account.id)).tags).toEqual(['new-tag']);
  for (const tags of [['bad tag'], [' '], ['same', ' same ']]) {
    await expect(
      updateCloudAccount(
        pool,
        account.id,
        { ...editable(changed), tags },
        context,
      ),
    ).rejects.toThrow();
  }
  expect((await getCloudAccountHistory(pool, account.id)).items).toHaveLength(
    2,
  );
});
