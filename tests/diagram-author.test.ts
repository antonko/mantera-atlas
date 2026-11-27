import { afterAll, beforeEach, expect, test } from 'vitest';
import { getArchitecture } from '@/server/db/architecture';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { saveArchitectureLayout } from '@/server/domain/architecture-layout';
import { createEntity, listChanges } from '@/server/domain/catalog';
import {
  getProductDiagram,
  saveProductLayout,
} from '@/server/domain/product-diagram';
import {
  getServiceDiagram,
  saveServiceLayout,
} from '@/server/domain/service-diagram';
import { clearCatalog, testEditor } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');
beforeEach(async () => {
  await applyMigrations(pool);
  await clearCatalog(pool);
});
afterAll(() => pool.end());

test('all layouts atomically record their author; mixed history keeps cursor, type and owner', async () => {
  const author = await testEditor(pool);
  const product = await createEntity(
    pool,
    'Product',
    { name: 'Продукт' },
    { origin: 'import' },
  );
  const service = await createEntity(
    pool,
    'Service',
    { name: 'Сервис', product_id: product.id },
    { origin: 'import' },
  );
  const productGraph = await getProductDiagram(pool, product.id);
  const serviceGraph = await getServiceDiagram(pool, service.id);
  const layout = (ids: string[]) => ({
    positions: Object.fromEntries(ids.map((id) => [id, { x: 10, y: 20 }])),
    viewport: { x: 0, y: 0, zoom: 1 },
  });
  const layouts = [
    {
      owner: product.id,
      value: layout(productGraph.nodes.map((n) => n.id)),
      save: saveProductLayout.bind(null, pool, product.id),
    },
    {
      owner: service.id,
      value: layout(serviceGraph.nodes.map((n) => n.id)),
      save: saveServiceLayout.bind(null, pool, service.id),
    },
    {
      owner: null,
      value: layout([`unplaced/${service.id}`, 'unplaced']),
      save: saveArchitectureLayout.bind(null, pool),
    },
  ];
  for (const entry of layouts) {
    const snapshot = async () =>
      (
        await pool.query(`SELECT
      (SELECT jsonb_agg(d ORDER BY id) FROM diagrams d) AS diagrams,
      (SELECT jsonb_agg(n ORDER BY diagram_id,node_key) FROM diagram_nodes n) AS nodes,
      (SELECT jsonb_agg(a ORDER BY seq) FROM audit_events a) AS events`)
      ).rows;
    const initial = await snapshot();
    await expect(
      entry.save(0, entry.value, {
        ...author,
        actor_user_id: crypto.randomUUID(),
      }),
    ).rejects.toThrow();
    expect(await snapshot()).toEqual(initial);
    expect(await entry.save(0, entry.value, author)).toBe(1);
    const afterFirst = await snapshot();
    await expect(
      entry.save(1, entry.value, {
        ...author,
        actor_user_id: crypto.randomUUID(),
      }),
    ).rejects.toThrow();
    expect(await snapshot()).toEqual(afterFirst);
    expect(await entry.save(1, entry.value, author)).toBe(2);
    const afterSecond = await snapshot();
    await expect(entry.save(1, entry.value, author)).rejects.toMatchObject({
      status: 409,
    });
    expect(await snapshot()).toEqual(afterSecond);
  }
  const all = await listChanges(pool);
  expect(all.items).toHaveLength(8);
  for (const entry of layouts) {
    const events = all.items.filter(
      (e) => e.object_type === null && e.owner_id === entry.owner,
    );
    expect(events).toMatchObject([
      {
        action: 'update',
        revision: 2,
        actor_user_id: author.actor_user_id,
        actor_label: author.actor_label,
        origin: 'web',
        object_id: null,
      },
      {
        action: 'create',
        revision: 1,
        actor_user_id: author.actor_user_id,
        actor_label: author.actor_label,
        origin: 'web',
        object_id: null,
      },
    ]);
  }
  expect((await getArchitecture(pool)).revision).toBe(2);
  const paged = [];
  let cursor: string | undefined;
  do {
    const page = await listChanges(pool, { limit: 3, cursor });
    paged.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  expect(paged).toEqual(all.items);
  expect(
    (await listChanges(pool, { object_type: 'Service' })).items,
  ).toMatchObject([{ object_type: 'Service', object_id: service.id }]);
  expect(
    (await listChanges(pool, { object_type: 'Service' })).items,
  ).toHaveLength(1);
});
