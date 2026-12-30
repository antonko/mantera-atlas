import { afterAll, expect, test } from 'vitest';
import { restorePositions } from '@/components/diagrams/positions';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createEntity,
  operateEntity,
  previewArchive,
} from '@/server/domain/catalog';
import {
  getProductDiagram,
  saveProductLayout,
} from '@/server/domain/product-diagram';
import { clearCatalog, testEditor } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');
afterAll(() => pool.end());
test('product graph scopes dependencies and integrations, restores only current nodes and protects concurrent saves', async () => {
  await applyMigrations(pool);
  await clearCatalog(pool);
  const create = (
    type: Parameters<typeof createEntity>[1],
    fields: Record<string, unknown>,
  ) => createEntity(pool, type, fields, { origin: 'import' });
  const product = await create('Product', { name: 'Product' });
  const ext = await create('ExternalSystem', { name: 'External' });
  const sibling = await create('Service', { name: 'Outside' });
  const api = await create('Service', {
    name: 'API',
    product_id: product.id,
    kind: 'api',
    web_exposure: 'public',
    environment_links: [
      { title: 'Prod', url: 'https://example.com/' },
      { title: 'Docs', url: 'https://example.com/docs' },
    ],
  });
  const other = await create('Product', { name: 'Other' });
  const foreign = await create('Service', {
    name: 'Foreign',
    product_id: other.id,
  });
  const db = await create('DataResource', { name: 'DB', kind: 'postgres' });
  const old = await create('DataResource', { name: 'Old', kind: 'redis' });
  const ui = await create('Service', {
    name: 'UI',
    product_id: product.id,
    dependencies: [api, sibling, foreign].map((s) => ({
      depends_on_service_id: s.id,
    })),
    integrations: [{ external_system_id: ext.id }],
    data_resources: [db, old].map((r) => ({
      data_resource_id: r.id,
      purpose: 'Хранение заказов',
    })),
  });
  await operateEntity(
    pool,
    'DataResource',
    old.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'DataResource', old.id)).plan_id,
      expected_revision: 1,
    },
    { origin: 'import' },
  );
  const graph = await getProductDiagram(pool, product.id);
  expect(graph.revision).toBe(0);
  expect(graph.nodes.map((n) => n.id).sort()).toEqual(
    [api.id, ui.id, ext.id, sibling.id, foreign.id, db.id].sort(),
  );
  expect(graph.edges.map((e) => e.target).sort()).toEqual(
    [api.id, ext.id, sibling.id, foreign.id, db.id].sort(),
  );
  expect(graph.edges.find((e) => e.target === db.id)).toMatchObject({
    relation: 'uses',
    purpose: 'Хранение заказов',
  });
  const node = (id: string) => graph.nodes.find((n) => n.id === id);
  expect(node(db.id)).toMatchObject({
    kind: 'DataResource',
    data_kind: 'postgres',
    member: false,
  });
  expect(node(foreign.id)).toMatchObject({
    member: false,
    product_name: 'Other',
  });
  expect(node(sibling.id)).toMatchObject({ member: false, product_name: null });
  expect(node(api.id)).toMatchObject({
    member: true,
    service_kind: 'api',
    web_exposure: 'public',
    links: [
      { title: 'Prod', url: 'https://example.com/' },
      { title: 'Docs', url: 'https://example.com/docs' },
    ],
  });
  const positions = Object.fromEntries(
    graph.nodes.map((n, i) => [n.id, { x: i * 270, y: 20 }]),
  );
  const author = await testEditor(pool);
  const layout = { positions, viewport: { x: 40, y: 25, zoom: 0.8 } };
  const saves = await Promise.allSettled(
    [0, 1].map(() => saveProductLayout(pool, product.id, 0, layout, author)),
  );
  expect(saves.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
  expect(saves.find((s) => s.status === 'rejected')).toMatchObject({
    reason: { status: 409 },
  });
  expect(await getProductDiagram(pool, product.id)).toMatchObject({
    revision: 1,
    layout,
  });
  const added = await create('Service', {
    name: 'New',
    product_id: product.id,
  });
  const updated = await getProductDiagram(pool, product.id);
  const next = restorePositions(
    updated.nodes,
    { ...positions, [added.id]: positions[ui.id] },
    positions,
  );
  expect(next).toMatchObject(positions);
  expect(next[added.id]).not.toEqual(positions[ui.id]);
  await expect(
    saveProductLayout(pool, product.id, 1, layout, author),
  ).rejects.toMatchObject({ status: 409 });
  expect(
    await saveProductLayout(
      pool,
      product.id,
      1,
      {
        ...layout,
        positions: next,
      },
      author,
    ),
  ).toBe(2);
  expect(
    (
      await pool.query(
        'SELECT before,after FROM audit_events WHERE diagram_id IS NOT NULL ORDER BY seq DESC LIMIT 1',
      )
    ).rows[0],
  ).toMatchObject({ before: layout, after: { positions: next } });
});
