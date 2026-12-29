import { afterAll, beforeEach, expect, test } from 'vitest';
import { getArchitecture } from '@/server/db/architecture';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createEntity,
  editableFields,
  findEntitiesByExternalKeys,
  getEntity,
  getEntityHistory,
  getListSummaries,
  getRelations,
  listChanges,
  listEntities,
  operateEntity,
  previewArchive,
  searchCatalog,
  updateEntity,
} from '@/server/domain/catalog';
import {
  selectEnvironment,
  serviceSchema,
} from '@/server/domain/catalog-schema';
import { applyChanges, planChanges } from '@/server/domain/desired-state';
import { getProductDiagram } from '@/server/domain/product-diagram';
import {
  getServiceDiagram,
  saveServiceLayout,
} from '@/server/domain/service-diagram';
import { getServiceImpact } from '@/server/domain/service-impact';
import { clearCatalog, testEditor } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');
const context = { origin: 'import' as const };
beforeEach(async () => {
  await applyMigrations(pool);
  await clearCatalog(pool);
  await createEntity(
    pool,
    'Environment',
    { name: 'Стенд QA', slug: 'qa' },
    context,
  );
});
afterAll(() => pool.end());
const service = async (fields: Record<string, unknown>) =>
  serviceSchema.parse(await createEntity(pool, 'Service', fields, context));
const read = async (id: string) =>
  serviceSchema.parse(await getEntity(pool, 'Service', id));
async function change(
  id: string,
  environment: string,
  fields: Record<string, unknown>,
) {
  const current = selectEnvironment(await read(id), environment);
  return serviceSchema.parse(
    await updateEntity(
      pool,
      'Service',
      id,
      {
        ...editableFields('Service', current),
        ...fields,
        expected_revision: current.revision,
      },
      context,
    ),
  );
}
test('Переименование в справочнике сохраняет связи. Занятые записи и последнюю конфигурацию убрать нельзя', async () => {
  const api = await service({ name: 'API', environment: 'qa' });
  const env = (await listEntities(pool, 'Environment', { q: 'qa' })).items[0];
  await updateEntity(
    pool,
    'Environment',
    env.id,
    { name: 'Тестирование', expected_revision: 1 },
    context,
  );
  expect(
    (await listEntities(pool, 'Service', { environment: 'qa' })).total,
  ).toBe(1);
  expect(
    (await listEntities(pool, 'Service', { environment: 'production' })).total,
  ).toBe(0);
  await expect(change(api.id, 'bad', {})).rejects.toMatchObject({
    status: 400,
  });
  await expect(
    change(api.id, 'qa', { remove_environment: true }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    updateEntity(
      pool,
      'Environment',
      env.id,
      { name: 'QA', slug: 'new', expected_revision: 2 },
      context,
    ),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    previewArchive(pool, 'Environment', env.id),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    operateEntity(
      pool,
      'Environment',
      env.id,
      'archive',
      {
        expected_revision: 2,
        plan_id: '0'.repeat(64),
      },
      context,
    ),
  ).rejects.toMatchObject({ status: 400 });
  expect((await read(api.id)).revision).toBe(1);
});
test('Схема сервиса показывает только ссылки выбранного окружения', async () => {
  const production = { title: 'API', url: 'https://api.example.test/' };
  const qa = { title: 'QA', url: 'https://qa.example.test/' };
  const api = await service({
    name: 'API',
    links: [{ title: 'Документация', url: 'https://docs.example.test/' }],
    environment_links: [production],
  });
  await change(api.id, 'qa', { environment_links: [qa] });
  expect((await getServiceDiagram(pool, api.id)).nodes[0].links).toEqual([
    production,
  ]);
  expect((await getServiceDiagram(pool, api.id, 'qa')).nodes[0].links).toEqual([
    qa,
  ]);
});

test.each([true, false])(
  'План различает существующую и новую конфигурации цели, обратный порядок %s',
  async (reverse) => {
    const a = await service({ name: 'A' });
    const b = await service({ name: 'B' });
    const objects = [
      {
        object_type: 'Service',
        slug: b.slug,
        fields: {
          environment: 'qa',
          dependencies: [{ depends_on_service: a.slug }],
        },
      },
      {
        object_type: 'Service',
        slug: a.slug,
        fields: {
          environment: 'qa',
          dependencies: [
            { depends_on_service: b.slug, target_environment: 'production' },
          ],
        },
      },
    ];
    const input = { objects: reverse ? objects.reverse() : objects };
    const plan = await planChanges(pool, input, context);
    expect(plan.errors).toEqual([]);
    expect(plan.summary.update).toBe(2);
    await applyChanges(pool, { ...input, plan_id: plan.plan_id }, context);
    expect(
      selectEnvironment(await read(a.id), 'qa').dependencies,
    ).toMatchObject([
      { depends_on_service_id: b.id, target_environment: 'production' },
    ]);
    expect(
      selectEnvironment(await read(b.id), 'qa').dependencies,
    ).toMatchObject([{ depends_on_service_id: a.id }]);
    expect((await planChanges(pool, input, context)).summary.unchanged).toBe(2);
  },
);

test('Раздельные графы, раскладки, явный переход между средами и транзитивное влияние', async () => {
  const product = await createEntity(pool, 'Product', { name: 'Web' }, context);
  const db = await createEntity(
    pool,
    'DataResource',
    { name: 'Test cache', kind: 'redis' },
    context,
  );
  const auth = await service({ name: 'Auth' });
  const api = await service({
    name: 'API',
    product_id: product.id,
    dependencies: [{ depends_on_service_id: auth.id }],
  });
  const dep = { depends_on_service_id: auth.id, required: true };
  await expect(
    change(api.id, 'qa', { dependencies: [dep] }),
  ).rejects.toMatchObject({ status: 400 });
  await change(api.id, 'qa', {
    data_resources: [{ data_resource_id: db.id }],
    stack: [{ name: 'node', version: '26' }],
  });
  const ui = await service({
    name: 'UI',
    environment: 'qa',
    dependencies: [{ depends_on_service_id: api.id }],
  });
  expect(
    (await getServiceImpact(pool, auth.id)).groups.flatMap((g) =>
      g.services.map((s) => s.id),
    ),
  ).toEqual([api.id]);
  expect(
    (await getProductDiagram(pool, product.id, 'qa')).nodes.map((n) => n.id),
  ).toEqual(expect.arrayContaining([api.id, db.id]));
  expect(
    (await getProductDiagram(pool, product.id)).nodes.map((n) => n.id),
  ).not.toContain(db.id);
  expect(
    (await getArchitecture(pool, 'qa')).relations.some((e) =>
      e.target.includes(db.id),
    ),
  ).toBe(true);
  expect(
    (await getArchitecture(pool)).relations.some((e) =>
      e.target.includes(db.id),
    ),
  ).toBe(false);
  const updated = await change(api.id, 'qa', {
    dependencies: [{ ...dep, target_environment: 'production' }],
  });
  await expect(
    updateEntity(
      pool,
      'Service',
      api.id,
      { name: 'API', environment: 'qa', expected_revision: 1 },
      context,
    ),
  ).rejects.toMatchObject({
    status: 409,
    body: {
      current: { environment: 'qa', stack: [{ name: 'node', version: '26' }] },
    },
  });
  expect(updated.stack).toEqual([]);
  expect(selectEnvironment(updated, 'qa').stack[0].version).toBe('26');
  expect(
    (await getServiceImpact(pool, auth.id)).groups.flatMap((g) =>
      g.services.map((s) => s.id),
    ),
  ).toContain(ui.id);
  expect(
    (await getServiceImpact(pool, api.id)).groups.flatMap((g) => g.services),
  ).toHaveLength(0);
  const graph = await getServiceDiagram(pool, api.id, 'qa');
  expect(
    graph.nodes.some(
      (n) => n.service_id === auth.id && n.environment === 'production',
    ),
  ).toBe(true);
  const layout = {
    positions: Object.fromEntries(
      graph.nodes.map((n) => [n.id, { x: 10, y: 20 }]),
    ),
    viewport: { x: 1, y: 2, zoom: 1 },
  };
  await saveServiceLayout(
    pool,
    api.id,
    0,
    layout,
    await testEditor(pool),
    'qa',
  );
  expect((await getServiceDiagram(pool, api.id, 'qa')).layout).toEqual(layout);
  expect((await getServiceDiagram(pool, api.id)).layout).toBeNull();
  await expect(
    change(api.id, 'qa', { remove_environment: true }),
  ).rejects.toMatchObject({ status: 400 });
});
test('Желаемое состояние меняет только выбранное окружение, повтор идемпотентен, удаление и откат сохраняют аудит', async () => {
  const host = await createEntity(pool, 'Host', { name: 'Server' }, context);
  const api = await service({
    name: 'API',
    hosts: [{ host_id: host.id, runtime: 'docker' }],
  });
  const input = {
    objects: [
      {
        object_type: 'Service',
        slug: api.slug,
        fields: {
          environment: 'qa',
          hosts: [{ host: host.slug, runtime: 'swarm' }],
          external_keys: [{ key: 'qa:api', environment: 'qa' }],
        },
      },
    ],
  };
  const plan = await planChanges(pool, input, context);
  expect(plan.errors).toEqual([]);
  await applyChanges(pool, { ...input, plan_id: plan.plan_id }, context);
  expect((await planChanges(pool, input, context)).summary.unchanged).toBe(1);
  expect((await read(api.id)).hosts[0].runtime).toBe('docker');
  expect((await getRelations(pool, 'Host', host.id)).incoming).toHaveLength(2);
  expect(
    (
      await getEntityHistory(pool, 'Service', api.id, {
        environment: 'production',
      })
    ).items,
  ).toHaveLength(1);
  const removed = await change(api.id, 'qa', { remove_environment: true });
  expect(removed.external_keys).toEqual([]);
  await operateEntity(
    pool,
    'Service',
    api.id,
    'revert',
    { expected_revision: removed.revision, target_revision: 2 },
    context,
  );
  expect(selectEnvironment(await read(api.id), 'qa').hosts[0].runtime).toBe(
    'swarm',
  );
  await operateEntity(
    pool,
    'Host',
    host.id,
    'archive',
    {
      expected_revision: 1,
      plan_id: (await previewArchive(pool, 'Host', host.id)).plan_id,
    },
    context,
  );
  const cleaned = await read(api.id);
  expect(cleaned.hosts).toEqual([]);
  expect(cleaned.other_environments[0].hosts).toEqual([]);
  expect(cleaned.revision).toBe(5);
  await operateEntity(
    pool,
    'Service',
    api.id,
    'revert',
    { expected_revision: 5, target_revision: 2 },
    context,
  );
  expect((await read(api.id)).other_environments[0].hosts).toEqual([]);
});

test.each([true, false])(
  'Откат после архива сохраняет замену репозитория независимо от состава окружений (удаление QA %s)',
  async (remove) => {
    const repo = async (name: string) =>
      createEntity(
        pool,
        'Repository',
        { name, url: 'https://example.test/' + name },
        context,
      );
    const first = await repo('first'),
      replacement = await repo('replacement');
    const api = await service({
      name: 'API',
      environment: 'qa',
      repositories: [{ repository_id: first.id }],
    });
    await change(api.id, 'production', {});
    if (remove) await change(api.id, 'qa', { remove_environment: true });
    const plan = await previewArchive(pool, 'Service', api.id);
    const archived = await operateEntity(
      pool,
      'Service',
      api.id,
      'archive',
      { expected_revision: plan.expected_revision, plan_id: plan.plan_id },
      context,
    );
    await operateEntity(
      pool,
      'Service',
      api.id,
      'restore',
      { expected_revision: archived.revision },
      context,
    );
    const repositories = [{ repository_id: replacement.id }];
    const changed = await change(api.id, 'production', { repositories });
    const result = await operateEntity(
      pool,
      'Service',
      api.id,
      'revert',
      { expected_revision: changed.revision, target_revision: 1 },
      context,
    );
    expect(result).toMatchObject({
      environment: 'qa',
      repositories,
      other_environments: [],
    });
    expect(
      (await getRelations(pool, 'Repository', first.id)).incoming,
    ).toHaveLength(0);
  },
);

test('Поиск и счётчик связей учитывают выбранную конфигурацию до пагинации', async () => {
  const api = await service({
    name: 'API',
    stack: [{ name: 'node', version: '22' }],
    links: [{ title: 'Скрытая', url: 'https://hidden.example.test/' }],
  });
  const host = await createEntity(pool, 'Host', { name: 'Server' }, context);
  await change(api.id, 'qa', {
    stack: [{ name: 'node', version: '24' }],
    hosts: [{ host_id: host.id }],
    environment_links: [
      { title: 'Инструкция QA', url: 'https://qa.example.test/' },
    ],
    external_keys: [{ key: 'qa-only', environment: 'qa' }],
  });
  for (const q of ['node 24', 'qa-only', 'Инструкция QA', 'qa.example.test']) {
    expect(
      (await listEntities(pool, 'Service', { environment: 'production', q }))
        .total,
    ).toBe(0);
    expect(await listEntities(pool, 'Service', { q })).toMatchObject({
      total: 1,
      items: [{ environment: 'qa' }],
    });
    expect((await searchCatalog(pool, { q })).items).toMatchObject([
      { id: api.id, environment: 'qa' },
    ]);
  }
  expect(
    (await searchCatalog(pool, { q: 'hidden.example.test' })).items,
  ).toEqual([]);
  expect(
    (await findEntitiesByExternalKeys(pool, { keys: ['qa-only'] })).items[0]
      .object,
  ).toMatchObject({ environment: 'qa' });
  for (const [environment, count] of [
    ['qa', 1],
    ['production', 0],
  ] as const) {
    const { items } = await listEntities(pool, 'Service', { environment });
    expect(
      (await getListSummaries(pool, 'Service', items))[api.id].relations,
    ).toBe(count);
  }
});

test('Размещение и поисковый запрос должны совпасть в одной конфигурации', async () => {
  const cluster = await createEntity(
    pool,
    'KubernetesCluster',
    { name: 'Кластер' },
    context,
  );
  const api = await service({
    name: 'API',
    stack: [{ name: 'node', version: '22' }],
  });
  await change(api.id, 'qa', {
    clusters: [{ kubernetes_cluster_id: cluster.id }],
    stack: [{ name: 'node', version: '24' }],
  });
  const filter = { placement: 'kubernetes' };
  expect(
    await listEntities(pool, 'Service', { ...filter, q: 'node 22' }),
  ).toMatchObject({ total: 0 });
  expect(
    await listEntities(pool, 'Service', {
      ...filter,
      environment: 'production',
    }),
  ).toMatchObject({ total: 0 });
  for (const q of ['node 24', 'API', ''])
    expect(await listEntities(pool, 'Service', { ...filter, q })).toMatchObject(
      { total: 1, items: [{ environment: 'qa' }] },
    );
});

test('Изменения общих ключей видны во всех окружениях, а локальных только в своём', async () => {
  const api = await service({
    name: 'API',
    external_keys: [{ key: 'shared', url: 'https://first.example.test' }],
  });
  await change(api.id, 'qa', {});
  const shared = { key: 'shared', url: 'https://second.example.test' };
  await change(api.id, 'qa', { external_keys: [shared] });
  const scoped = { key: 'qa-only', environment: 'qa' };
  await change(api.id, 'qa', { external_keys: [shared, scoped] });
  await change(api.id, 'qa', { external_keys: [scoped] });
  const history = async (environment: string) =>
    (
      await getEntityHistory(pool, 'Service', api.id, { environment })
    ).items.map((event) => event.revision);
  expect(await history('production')).toEqual([5, 3, 1]);
  expect(await history('qa')).toEqual([5, 4, 3, 2, 1]);
});

test('Входящая история следует за окружением цели при переносе и снятии связи', async () => {
  const target = await service({ name: 'Цель', environment: 'qa' });
  const dependency = { depends_on_service_id: target.id };
  const consumer = await service({
    name: 'Клиент',
    dependencies: [{ ...dependency, target_environment: 'qa' }],
  });
  expect(
    (await getServiceImpact(pool, target.id)).groups[0].services[0].id,
  ).toBe(consumer.id);
  const history = async (environment: string) =>
    (
      await getEntityHistory(pool, 'Service', target.id, {
        environment,
        scope: 'incoming',
      })
    ).items.map((e) => e.revision);
  expect(await history('qa')).toEqual([1]);
  expect(await history('production')).toEqual([]);
  await change(target.id, 'production', {});
  await change(consumer.id, 'production', { dependencies: [dependency] });
  await change(consumer.id, 'production', { dependencies: [] });
  expect(await history('qa')).toEqual([2, 1]);
  expect(await history('production')).toEqual([3, 2]);
});

test('История содержит удалённые конфигурации и сохранения собственной схемы', async () => {
  const api = await service({ name: 'API' });
  await change(api.id, 'qa', {});
  const removed = await change(api.id, 'qa', { remove_environment: true });
  await expect(
    updateEntity(
      pool,
      'Service',
      api.id,
      {
        name: 'API',
        expected_revision: removed.revision - 1,
        environment: 'qa',
      },
      context,
    ),
  ).rejects.toMatchObject({
    body: { current: { environment: 'production', other_environments: [] } },
  });
  const viewport = { x: 1, y: 2, zoom: 1, canvas: { width: 950, height: 500 } };
  await saveServiceLayout(
    pool,
    api.id,
    0,
    { positions: { [api.id]: { x: 1, y: 2 } }, viewport },
    await testEditor(pool),
  );
  expect(
    (
      await listChanges(pool, {
        object_id: api.id,
        object_type: 'Service',
        limit: 1,
      })
    ).items[0],
  ).toMatchObject({ owner_id: api.id, owner_name: api.name });
  expect((await listChanges(pool, { object_id: api.id })).items).toMatchObject([
    { owner_id: api.id, owner_name: api.name, after: { viewport } },
    { environment: 'qa', revision: 3 },
    { environment: 'qa', revision: 2 },
    { environment: 'production', revision: 1 },
  ]);
});
