import { afterAll, beforeEach, expect, test } from 'vitest';
import { getArchitecture } from '@/server/db/architecture';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createEntity,
  getEntity,
  getRelations,
  operateEntity,
  previewArchive,
  updateEntity,
} from '@/server/domain/catalog';
import { getProductDiagram } from '@/server/domain/product-diagram';
import { clearCatalog } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');
const context = { origin: 'import' } as const;
beforeEach(async () => {
  await applyMigrations(pool);
  await clearCatalog(pool);
});
afterAll(() => pool.end());

test('archive confirms both directions and records all changes atomically', async () => {
  const site = await createEntity(
    pool,
    'Hosting',
    { name: 'Cloud', hosting_kind: 'owned', provider: 'Atlas' },
    context,
  );
  const host = await createEntity(
    pool,
    'Host',
    { name: 'Node', hosting_id: site.id },
    context,
  );
  const service = await createEntity(
    pool,
    'Service',
    { name: 'Shop', hosts: [{ host_id: host.id }] },
    context,
  );
  const first = await previewArchive(pool, 'Host', host.id);
  const archive = (plan_id?: string) =>
    operateEntity(
      pool,
      'Host',
      host.id,
      'archive',
      { expected_revision: 1, plan_id },
      context,
    );
  expect(first.relations.outgoing).toHaveLength(1);
  expect(first.relations.incoming).toHaveLength(1);
  await expect(archive()).rejects.toMatchObject({
    body: { code: 'PROPOSAL_CHANGED' },
  });
  const db = await createEntity(
    pool,
    'DataResource',
    { name: 'Store', kind: 'postgres', host_id: host.id },
    context,
  );
  await expect(archive(first.plan_id)).rejects.toMatchObject({
    body: { code: 'PROPOSAL_CHANGED' },
  });
  const plan = await previewArchive(pool, 'Host', host.id);
  expect(plan.relations.incoming).toHaveLength(2);
  await pool.query(
    "CREATE FUNCTION fail_archive() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'archive failed'; END $$",
  );
  try {
    await pool.query(
      "CREATE TRIGGER fail_archive BEFORE INSERT ON audit_events FOR EACH ROW WHEN (NEW.action='archive') EXECUTE FUNCTION fail_archive()",
    );
    await expect(archive(plan.plan_id)).rejects.toThrow('archive failed');
  } finally {
    await pool.query(
      'DROP TRIGGER IF EXISTS fail_archive ON audit_events; DROP FUNCTION fail_archive()',
    );
  }
  expect(await getEntity(pool, 'Service', service.id)).toEqual(service);
  expect(await getEntity(pool, 'DataResource', db.id)).toEqual(db);
  expect(await getEntity(pool, 'Host', host.id)).toEqual(host);
  await archive(plan.plan_id);
  expect(await getRelations(pool, 'Host', host.id)).toMatchObject({
    incoming: [],
    outgoing: [],
  });
  expect(await getEntity(pool, 'Service', service.id)).toMatchObject({
    hosts: [],
    revision: 2,
  });
  expect(await getEntity(pool, 'DataResource', db.id)).toMatchObject({
    host_id: null,
    revision: 2,
  });
  const events = await pool.query(
    'SELECT transaction_id FROM audit_events WHERE revision=2',
  );
  expect(events.rows).toHaveLength(3);
  expect(new Set(events.rows.map((row) => row.transaction_id)).size).toBe(1);
  const map = await getArchitecture(pool);
  expect(JSON.stringify(map.sites)).not.toContain(host.id);
  expect(
    map.sites
      .find((s) => s.id === 'unplaced')
      ?.children.map((child) => child.object?.id)
      .sort(),
  ).toEqual([db.id, service.id].sort());
  await expect(
    updateEntity(
      pool,
      'Host',
      host.id,
      { name: 'Edited', expected_revision: 2 },
      context,
    ),
  ).rejects.toMatchObject({ body: { code: 'ARCHIVED_OBJECT' } });
  await operateEntity(
    pool,
    'Host',
    host.id,
    'restore',
    { expected_revision: 2 },
    context,
  );
  await operateEntity(
    pool,
    'Host',
    host.id,
    'revert',
    { expected_revision: 3, target_revision: 1 },
    context,
  );
  expect(await getRelations(pool, 'Host', host.id)).toMatchObject({
    incoming: [],
    outgoing: [],
  });
});

test('migration detaches old archives once, preserving unrelated links and audit', async () => {
  const product = await createEntity(
    pool,
    'Product',
    { name: 'Old product' },
    context,
  );
  const old = await createEntity(
    pool,
    'Service',
    { name: 'Old service', product_id: product.id },
    context,
  );
  const current = await createEntity(
    pool,
    'Service',
    { name: 'Current' },
    context,
  );
  const service = await createEntity(
    pool,
    'Service',
    {
      name: 'API',
      product_id: product.id,
      external_keys: [{ key: 'system:api' }],
      dependencies: [
        { depends_on_service_id: old.id },
        { depends_on_service_id: current.id, purpose: 'login' },
      ],
    },
    context,
  );
  // Состояние до обновления: архивные источники и цели ещё участвуют в графе.
  await pool.query('UPDATE products SET archived_at=now() WHERE id=$1', [
    product.id,
  ]);
  await pool.query('UPDATE services SET archived_at=now() WHERE id=$1', [
    old.id,
  ]);
  await applyMigrations(pool);
  await applyMigrations(pool);
  await expect(getProductDiagram(pool, product.id)).rejects.toMatchObject({
    status: 404,
  });
  expect(await getEntity(pool, 'Service', old.id)).toMatchObject({
    product_id: null,
    revision: 2,
    archived_at: expect.any(String),
  });
  const updated = await getEntity(pool, 'Service', service.id);
  expect(updated).toMatchObject({
    product_id: null,
    revision: 2,
    external_keys: service.external_keys,
    dependencies: [{ depends_on_service_id: current.id, purpose: 'login' }],
  });
  const events = await pool.query(
    'SELECT before,after,actor_kind FROM audit_events WHERE revision=2 AND object_id=$1',
    [service.id],
  );
  expect(events.rows).toEqual([
    { before: service, after: updated, actor_kind: 'system' },
  ]);
  await operateEntity(
    pool,
    'Service',
    old.id,
    'restore',
    { expected_revision: 2 },
    context,
  );
  await operateEntity(
    pool,
    'Product',
    product.id,
    'restore',
    { expected_revision: 1 },
    context,
  );
  expect(
    await operateEntity(
      pool,
      'Service',
      service.id,
      'revert',
      { expected_revision: 2, target_revision: 1 },
      context,
    ),
  ).toMatchObject({
    product_id: null,
    dependencies: [{ depends_on_service_id: current.id }],
  });
});
