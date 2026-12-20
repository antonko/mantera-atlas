import { afterAll, expect, test } from 'vitest';
import { arrangeService } from '@/components/diagrams/automatic-layout';
import { serviceFrames } from '@/components/diagrams/frames';
import {
  frameBounds,
  height,
  restorePositions,
  width,
} from '@/components/diagrams/positions';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createEntity,
  getEntity,
  operateEntity,
  previewArchive,
  updateEntity,
} from '@/server/domain/catalog';
import { DomainError } from '@/server/domain/errors';
import { hostGroupKey } from '@/server/domain/host-group';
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
const context = { origin: 'import' as const };
afterAll(() => pool.end());

test('service diagram keeps neighbours inside their servers and saves the view', async () => {
  await applyMigrations(pool);
  await clearCatalog(pool);
  const create = (
    type: Parameters<typeof createEntity>[1],
    fields: Record<string, unknown>,
  ) => createEntity(pool, type, fields, context);
  const product = await create('Product', { name: 'Витрина' });
  const other = await create('Product', { name: 'Оплата' });
  const alpha = await create('Host', { name: 'Alpha' });
  const spare = await create('Host', { name: 'Spare' });
  const retired = await create('Host', { name: 'Old' });
  const elsewhere = await create('Host', { name: 'Other' });
  const cluster = await create('KubernetesCluster', { name: 'Кластер' });
  const platform = await create('KubernetesCluster', { name: 'Платформа' });
  const retiredCluster = await create('KubernetesCluster', {
    name: 'Старый кластер',
  });
  const repository = await create('Repository', {
    name: 'Код',
    url: 'https://example.test/shop.git',
  });
  const external = await create('ExternalSystem', { name: 'Шлюз' });
  const database = await create('DataResource', {
    name: 'Заказы',
    kind: 'postgres',
    host_id: elsewhere.id,
  });
  const retiredData = await create('DataResource', {
    name: 'Старое',
    kind: 'redis',
  });
  const center = await create('Service', {
    name: 'Витрина API',
    product_id: product.id,
    web_exposure: 'public',
    repositories: [{ repository_id: repository.id }],
    hosts: [
      { host_id: alpha.id, runtime: 'docker' },
      { host_id: spare.id },
      { host_id: retired.id, runtime: 'vm-native' },
    ],
    clusters: [{ kubernetes_cluster_id: cluster.id }],
    data_resources: [
      { data_resource_id: database.id },
      { data_resource_id: retiredData.id },
    ],
    integrations: [{ external_system_id: external.id }],
  });
  const partner = await create('Service', {
    name: 'Воркер',
    product_id: other.id,
    hosts: [{ host_id: spare.id }, { host_id: alpha.id, runtime: 'docker' }],
    clusters: [{ kubernetes_cluster_id: cluster.id }],
    dependencies: [{ depends_on_service_id: center.id }],
  });
  const foreign = await create('Service', {
    name: 'Платежи',
    product_id: other.id,
    hosts: [{ host_id: elsewhere.id, runtime: 'swarm' }],
  });
  const unowned = await create('Service', { name: 'Почта' });
  const clustered = await create('Service', {
    name: 'Адаптер',
    clusters: [
      { kubernetes_cluster_id: platform.id },
      { kubernetes_cluster_id: retiredCluster.id },
    ],
  });
  const clusteredMate = await create('Service', {
    name: 'Очередь',
    clusters: [{ kubernetes_cluster_id: platform.id }],
  });
  const consumer = await create('Service', {
    name: 'Сайт',
    product_id: other.id,
    hosts: [{ host_id: elsewhere.id, runtime: 'swarm' }],
    dependencies: [
      { depends_on_service_id: center.id, purpose: 'Запрос заказов' },
    ],
  });
  await create('Service', {
    name: 'Транзитивный потребитель',
    dependencies: [{ depends_on_service_id: consumer.id }],
  });
  const archived = await create('Service', {
    name: 'Старый',
    dependencies: [{ depends_on_service_id: center.id }],
  });
  await updateEntity(
    pool,
    'Service',
    center.id,
    {
      name: center.name,
      product_id: product.id,
      expected_revision: center.revision,
      dependencies: [
        partner,
        foreign,
        unowned,
        archived,
        clustered,
        clusteredMate,
      ].map((service) => ({
        depends_on_service_id: service.id,
        purpose: service.id === partner.id ? 'Обмен заказами' : null,
      })),
    },
    context,
  );
  await operateEntity(
    pool,
    'Service',
    archived.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Service', archived.id)).plan_id,
      expected_revision: 1,
    },
    context,
  );
  await operateEntity(
    pool,
    'DataResource',
    retiredData.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'DataResource', retiredData.id))
        .plan_id,
      expected_revision: 1,
    },
    context,
  );
  await operateEntity(
    pool,
    'Host',
    retired.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Host', retired.id)).plan_id,
      expected_revision: 1,
    },
    context,
  );
  await operateEntity(
    pool,
    'KubernetesCluster',
    retiredCluster.id,
    'archive',
    {
      plan_id: (
        await previewArchive(pool, 'KubernetesCluster', retiredCluster.id)
      ).plan_id,
      expected_revision: 1,
    },
    context,
  );

  const graph = await getServiceDiagram(pool, center.id);
  expect(graph.nodes.map((node) => node.id).sort()).toEqual(
    [
      center.id,
      consumer.id,
      partner.id,
      foreign.id,
      unowned.id,
      clustered.id,
      clusteredMate.id,
      external.id,
      database.id,
    ].sort(),
  );
  const node = (id: string) => graph.nodes.find((item) => item.id === id);
  expect(node(center.id)).toMatchObject({
    center: true,
    member: true,
    web_exposure: 'public',
    placements: [
      {
        id: cluster.id,
        name: 'Кластер',
        kind: 'cluster',
        runtime: 'kubernetes',
      },
      { id: alpha.id, name: 'Alpha', kind: 'host', runtime: 'docker' },
      { id: spare.id, name: 'Spare', kind: 'host', runtime: null },
    ],
  });
  const partnerNode = node(partner.id);
  const centerNode = node(center.id);
  expect(partnerNode).toMatchObject({ member: true, product_name: null });
  expect(partnerNode && hostGroupKey(partnerNode)).toBe(
    centerNode && hostGroupKey(centerNode),
  );
  expect(node(foreign.id)).toMatchObject({
    member: true,
    product_name: null,
    placements: [
      { id: elsewhere.id, name: 'Other', kind: 'host', runtime: 'swarm' },
    ],
  });
  expect(node(unowned.id)).toMatchObject({
    member: true,
    product_name: null,
    placements: [],
  });
  expect(node(clustered.id)).toMatchObject({
    placements: [
      {
        id: platform.id,
        name: 'Платформа',
        kind: 'cluster',
        runtime: 'kubernetes',
      },
    ],
  });
  const clusteredNode = node(clustered.id);
  const mateNode = node(clusteredMate.id);
  expect(clusteredNode && hostGroupKey(clusteredNode)).toBe(
    mateNode && hostGroupKey(mateNode),
  );
  expect(clusteredNode && hostGroupKey(clusteredNode)).not.toBe(
    centerNode && hostGroupKey(centerNode),
  );
  expect(node(consumer.id)).toMatchObject({
    placements: [{ id: elsewhere.id, kind: 'host', runtime: 'swarm' }],
  });
  expect(serviceFrames(graph.nodes)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        label: 'Other · Swarm',
        members: expect.arrayContaining([consumer.id, foreign.id, database.id]),
      }),
      expect.objectContaining({
        label: 'Размещение не указано',
        members: [unowned.id],
      }),
    ]),
  );
  expect(graph.edges).toHaveLength(9);
  expect(graph.edges.find((edge) => edge.target === partner.id)?.purpose).toBe(
    'Обмен заказами',
  );
  expect(graph.edges.filter((edge) => edge.target === center.id)).toEqual(
    expect.arrayContaining([
      {
        source: consumer.id,
        target: center.id,
        relation: 'depends_on',
        purpose: 'Запрос заказов',
      },
      {
        source: partner.id,
        target: center.id,
        relation: 'depends_on',
        purpose: null,
      },
    ]),
  );
  const placed = await arrangeService(graph);
  expect(placed[partner.id].x).toBeGreaterThan(placed[center.id].x);
  // Смешанная группа может целиком перейти на другую сторону центра.
  expect(placed[foreign.id].x).toBe(placed[consumer.id].x);
  expect(placed[foreign.id].x).toBe(placed[database.id].x);
  expect(placed[center.id]).toEqual({ x: 0, y: 0 });

  const outgoingOnly = arrangeService({
    nodes: graph.nodes.filter(
      ({ id }) => id === center.id || id === partner.id,
    ),
    edges: graph.edges.filter((edge) => edge.target === partner.id),
  });
  expect(outgoingOnly[partner.id].x).toBeGreaterThan(outgoingOnly[center.id].x);
  expect(outgoingOnly[partner.id].y).toBe(outgoingOnly[center.id].y);
  const incomingOnly = arrangeService({
    nodes: graph.nodes.filter(
      ({ id }) => id === center.id || id === partner.id,
    ),
    edges: graph.edges.filter((edge) => edge.source === partner.id),
  });
  expect(incomingOnly[partner.id].x).toBeLessThan(incomingOnly[center.id].x);
  expect(incomingOnly[partner.id].y).toBe(incomingOnly[center.id].y);
  expect(placed[clustered.id].x).toBe(placed[clusteredMate.id].x);
  expect(Math.abs(placed[clustered.id].y - placed[clusteredMate.id].y)).toBe(
    height + 36,
  );

  const groups = Map.groupBy(graph.nodes, (n) => hostGroupKey(n) ?? n.id);
  const boxes = [...groups.values()].map((group) =>
    hostGroupKey(group[0])
      ? frameBounds(group.map((n) => placed[n.id]))
      : { ...placed[group[0].id], width, height },
  );
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) {
      expect(
        a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y,
      ).toBe(true);
    }

  const productGraph = await getProductDiagram(pool, product.id);
  expect(
    productGraph.nodes.find((item) => item.id === partner.id),
  ).toMatchObject({
    member: false,
    product_name: 'Оплата',
  });
  const author = await testEditor(pool);
  const productLayout = {
    positions: Object.fromEntries(
      productGraph.nodes.map((item, index) => [
        item.id,
        { x: index * 280, y: 10 },
      ]),
    ),
    viewport: { x: 4, y: 6, zoom: 1 },
  };
  const productRevision = await saveProductLayout(
    pool,
    product.id,
    0,
    productLayout,
    author,
  );
  const serviceLayout = {
    positions: Object.fromEntries(
      graph.nodes.map((item, index) => [item.id, { x: index * 300, y: 20 }]),
    ),
    viewport: { x: 8, y: 12, zoom: 1 },
  };
  const first = await Promise.allSettled([
    saveServiceLayout(pool, center.id, 0, serviceLayout, author),
    saveServiceLayout(pool, center.id, 0, serviceLayout, author),
  ]);
  expect(first.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
  const stored = await getServiceDiagram(pool, center.id);
  expect(stored.revision).toBe(1);
  expect(stored.layout).toEqual(serviceLayout);
  expect((await getProductDiagram(pool, product.id)).revision).toBe(
    productRevision,
  );

  const added = await create('Service', { name: 'Уведомления' });
  await updateEntity(
    pool,
    'Service',
    center.id,
    {
      name: center.name,
      product_id: product.id,
      expected_revision: (await getEntity(pool, 'Service', center.id)).revision,
      dependencies: [
        partner,
        foreign,
        unowned,
        clustered,
        clusteredMate,
        added,
      ].map((service) => ({ depends_on_service_id: service.id })),
    },
    context,
  );
  const next = await getServiceDiagram(pool, center.id);
  const kept = restorePositions(
    next.nodes,
    {
      ...serviceLayout.positions,
      [added.id]: serviceLayout.positions[center.id],
    },
    serviceLayout.positions,
  );
  expect(kept[center.id]).toEqual(serviceLayout.positions[center.id]);
  expect(kept[added.id]).not.toEqual(serviceLayout.positions[center.id]);
  await expect(
    saveServiceLayout(pool, center.id, next.revision, serviceLayout, author),
  ).rejects.toMatchObject({
    status: 409,
    body: { code: 'REVISION_CONFLICT' },
  });
  const updated = await saveServiceLayout(
    pool,
    center.id,
    next.revision,
    {
      positions: kept,
      viewport: serviceLayout.viewport,
    },
    author,
  );
  expect(updated).toBe(next.revision + 1);
  const audit = await pool.query<{
    object_id: string | null;
    object_type: string | null;
    diagram_id: string;
    before: { positions: Record<string, { x: number }> };
    after: { positions: Record<string, { x: number }> };
  }>(
    "SELECT object_id, object_type, diagram_id, before, after FROM audit_events WHERE action='update' AND diagram_id IS NOT NULL",
  );
  expect(audit.rows).toEqual([
    expect.objectContaining({
      object_id: null,
      object_type: null,
      before: expect.objectContaining({ positions: serviceLayout.positions }),
      after: expect.objectContaining({ positions: kept }),
    }),
  ]);
  expect(
    (
      await pool.query('SELECT object_id FROM diagrams WHERE id=$1', [
        audit.rows[0].diagram_id,
      ])
    ).rows[0].object_id,
  ).toBe(center.id);

  const alone = await create('Service', { name: 'Один' });
  expect(
    (await getServiceDiagram(pool, alone.id)).nodes.map((item) => item.id),
  ).toEqual([alone.id]);
  const closed = await create('Service', { name: 'Закрытый' });
  await operateEntity(
    pool,
    'Service',
    closed.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Service', closed.id)).plan_id,
      expected_revision: 1,
    },
    context,
  );
  await expect(getServiceDiagram(pool, closed.id)).rejects.toMatchObject({
    status: 404,
  });
  await expect(
    getServiceDiagram(pool, crypto.randomUUID()),
  ).rejects.toBeInstanceOf(DomainError);
});
