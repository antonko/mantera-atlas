import { randomUUID } from 'node:crypto';
import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import { ServiceImpactList } from '@/components/catalog/service-impact-list';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createEntity,
  operateEntity,
  previewArchive,
  updateEntity,
} from '@/server/domain/catalog';
import {
  getServiceDiagram,
  saveServiceLayout,
} from '@/server/domain/service-diagram';
import {
  getServiceImpact,
  type ServiceImpact,
} from '@/server/domain/service-impact';
import { callTool, clearCatalog, testEditor } from './catalog-fixtures';

const original = process.env.DATABASE_URL;
afterEach(() => {
  process.env.DATABASE_URL = original;
});
const pool = createPool('TEST_DATABASE_URL');
const context = { origin: 'import' as const };
beforeEach(async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await applyMigrations(pool);
  await clearCatalog(pool);
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
  process.env.DATABASE_URL = original;
});

function serviceNamed(impact: ServiceImpact, name: string) {
  return impact.groups
    .flatMap((group) => group.services)
    .find((service) => service.name === name);
}

test('service impact lists dependents without changing the catalog', async () => {
  const create = (
    type: Parameters<typeof createEntity>[1],
    fields: Record<string, unknown>,
  ) => createEntity(pool, type, fields, context);
  const shopTeam = await create('Team', { name: 'Витрина' });
  const payTeam = await create('Team', { name: 'Оплата' });
  const legacyTeam = await create('Team', { name: 'Наследие' });
  const shop = await create('Product', {
    name: 'Витрина',
    owner_team_id: shopTeam.id,
  });
  const ring = await create('Product', {
    name: 'Кольцо',
    owner_team_id: shopTeam.id,
  });
  const pay = await create('Product', {
    name: 'Оплата',
    owner_team_id: payTeam.id,
  });
  const retiredProduct = await create('Product', {
    name: 'Архивный продукт',
    owner_team_id: legacyTeam.id,
  });
  const auth = await create('Service', {
    name: 'Авторизация',
    product_id: shop.id,
  });
  const api = await create('Service', {
    name: 'Витрина API',
    product_id: ring.id,
    dependencies: [{ depends_on_service_id: auth.id, required: true }],
  });
  const ringA = await create('Service', {
    name: 'Кольцо A',
    product_id: ring.id,
    dependencies: [{ depends_on_service_id: auth.id, required: true }],
  });
  const ringB = await create('Service', {
    name: 'Кольцо B',
    product_id: ring.id,
    dependencies: [{ depends_on_service_id: ringA.id, required: true }],
  });
  const payments = await create('Service', {
    name: 'Платежи',
    product_id: pay.id,
    dependencies: [{ depends_on_service_id: api.id, required: true }],
  });
  const short = await create('Service', {
    name: 'Короткий',
    product_id: pay.id,
    dependencies: [{ depends_on_service_id: auth.id, required: false }],
  });
  const free = await create('Service', {
    name: 'Свободный',
    dependencies: [{ depends_on_service_id: auth.id, required: true }],
  });
  await create('Service', {
    name: 'Дальний',
    dependencies: [
      { depends_on_service_id: payments.id, required: true },
      { depends_on_service_id: short.id, required: true },
    ],
  });
  await create('Service', {
    name: 'Двойной',
    dependencies: [
      { depends_on_service_id: auth.id, required: true },
      { depends_on_service_id: free.id, required: null },
    ],
  });
  await create('Service', {
    name: 'Неясный',
    dependencies: [{ depends_on_service_id: auth.id, required: null }],
  });
  const heir = await create('Service', {
    name: 'Наследник',
    product_id: retiredProduct.id,
    dependencies: [{ depends_on_service_id: auth.id, required: true }],
  });
  const retired = await create('Service', {
    name: 'Старый клиент',
    product_id: pay.id,
    dependencies: [{ depends_on_service_id: auth.id, required: true }],
  });
  await create('Service', {
    name: 'Дальше',
    dependencies: [{ depends_on_service_id: retired.id, required: true }],
  });
  const updated = await updateEntity(
    pool,
    'Service',
    auth.id,
    {
      name: auth.name,
      product_id: shop.id,
      expected_revision: auth.revision,
      dependencies: [{ depends_on_service_id: ringB.id, required: true }],
    },
    context,
  );
  await operateEntity(
    pool,
    'Product',
    retiredProduct.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Product', retiredProduct.id))
        .plan_id,
      expected_revision: retiredProduct.revision,
    },
    context,
  );
  await operateEntity(
    pool,
    'Service',
    retired.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Service', retired.id)).plan_id,
      expected_revision: retired.revision,
    },
    context,
  );

  const impact = await getServiceImpact(pool, auth.id);
  const html = renderToStaticMarkup(
    createElement(
      MantineProvider,
      null,
      createElement(ServiceImpactList, { impact }),
    ),
  );
  expect(html).toContain('Команда: Витрина');
  expect(html).toContain('команда не назначена');
  expect(html).not.toContain('Команда: Авторизация');
  expect(html).not.toContain('Команда: Витрина API');
  expect(impact.source).toMatchObject({
    name: 'Авторизация',
    archived: false,
    team: { name: 'Витрина' },
  });
  expect(
    impact.groups.map((group) => group.product?.name ?? 'Без продукта'),
  ).toEqual(['Витрина', 'Кольцо', 'Оплата', 'Без продукта']);
  expect(impact.groups[0]?.services).toEqual([]);
  expect(impact.groups[0]?.product).toMatchObject({
    path: ['Авторизация', 'Витрина'],
    strength: 'обязательная',
    team: { name: 'Витрина' },
  });
  expect(impact.groups[1]?.services.map((service) => service.name)).toEqual([
    'Витрина API',
    'Кольцо A',
    'Кольцо B',
  ]);
  expect(impact.groups[1]?.product?.path).toEqual(
    expect.arrayContaining(['Авторизация']),
  );
  expect(impact.groups[1]?.product).toMatchObject({
    strength: 'обязательная',
    path: expect.any(Array),
  });
  expect(impact.groups[1]?.product?.path.at(-1)).toBe('Кольцо');
  expect(impact.groups[1]?.product?.path).toHaveLength(3);
  expect(impact.groups[2]?.services.map((service) => service.name)).toEqual([
    'Короткий',
    'Платежи',
  ]);
  expect(impact.groups[2]?.product).toMatchObject({
    path: ['Авторизация', 'Витрина API', 'Платежи', 'Оплата'],
    strength: 'обязательная',
    team: { name: 'Оплата' },
  });
  expect(impact.groups[3]?.services.map((service) => service.name)).toEqual([
    'Дальний',
    'Двойной',
    'Наследник',
    'Неясный',
    'Свободный',
  ]);
  expect(serviceNamed(impact, 'Витрина API')).toMatchObject({
    path: ['Авторизация', 'Витрина API'],
    strength: 'обязательная',
    team: { name: 'Витрина' },
  });
  expect(serviceNamed(impact, 'Кольцо B')).toMatchObject({
    path: ['Авторизация', 'Кольцо A', 'Кольцо B'],
    strength: 'обязательная',
  });
  expect(serviceNamed(impact, 'Платежи')).toMatchObject({
    path: ['Авторизация', 'Витрина API', 'Платежи'],
    strength: 'обязательная',
    team: { name: 'Оплата' },
  });
  expect(serviceNamed(impact, 'Короткий')?.strength).toBe('через optional');
  expect(serviceNamed(impact, 'Дальний')).toMatchObject({
    path: ['Авторизация', 'Витрина API', 'Платежи', 'Дальний'],
    strength: 'обязательная',
    team: null,
  });
  expect(serviceNamed(impact, 'Двойной')).toMatchObject({
    path: ['Авторизация', 'Двойной'],
    strength: 'обязательная',
  });
  expect(serviceNamed(impact, 'Неясный')?.strength).toBe('неизвестно');
  expect(serviceNamed(impact, 'Наследник')).toMatchObject({
    path: ['Авторизация', 'Наследник'],
    strength: 'обязательная',
    team: null,
  });
  const listed = impact.groups.flatMap((group) =>
    group.services.map((service) => service.name),
  );
  expect(listed).not.toContain('Авторизация');
  expect(listed).not.toContain('Старый клиент');
  expect(listed).not.toContain('Дальше');
  expect(new Set(listed).size).toBe(listed.length);
  expect(heir.id).toBe(serviceNamed(impact, 'Наследник')?.id);

  const mcp = await callTool<ServiceImpact | { error: { code: string } }>(
    'get_service_impact',
    { object_type: 'Service', id: auth.id },
  );
  expect(mcp.ok).toBe(true);
  expect(mcp.data).toEqual(impact);
  const missing = await callTool<{ error: { code: string; message: string } }>(
    'get_service_impact',
    { object_type: 'Service', id: randomUUID() },
  );
  expect(missing.ok).toBe(false);
  expect(missing.data.error).toMatchObject({
    code: 'NOT_FOUND',
    message: 'Сервис не найден',
  });
  const wrongType = await callTool<{
    error: { code: string; message: string };
  }>('get_service_impact', { object_type: 'Host', id: auth.id });
  expect(wrongType.ok).toBe(false);
  expect(wrongType.data.error).toMatchObject({
    code: 'VALIDATION_ERROR',
    message: 'Влияние в этом срезе считается только для сервиса',
  });

  const diagram = await getServiceDiagram(pool, auth.id);
  expect(diagram.nodes.map((node) => node.id)).toContain(api.id);
  await saveServiceLayout(
    pool,
    auth.id,
    diagram.revision,
    {
      positions: Object.fromEntries(
        diagram.nodes.map((node) => [node.id, { x: 12, y: 24 }]),
      ),
      viewport: { x: 1, y: 2, zoom: 1 },
    },
    await testEditor(pool),
  );
  const before = await getServiceDiagram(pool, auth.id);
  const events = async () =>
    Number(
      (
        await pool.query<{ count: number }>(
          'SELECT count(*)::int AS count FROM audit_events',
        )
      ).rows[0]?.count,
    );
  const beforeEvents = await events();
  await getServiceImpact(pool, auth.id);
  const after = await getServiceDiagram(pool, auth.id);
  expect(after.revision).toBe(before.revision);
  expect(after.layout).toEqual(before.layout);
  expect(await events()).toBe(beforeEvents);

  const archived = await getServiceImpact(pool, auth.id);
  await operateEntity(
    pool,
    'Service',
    auth.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Service', auth.id)).plan_id,
      expected_revision: updated.revision,
    },
    context,
  );
  expect(archived.source.archived).toBe(false);
  await expect(getServiceImpact(pool, auth.id)).rejects.toMatchObject({
    status: 404,
  });
  const empty = await create('Service', { name: 'Пустой' });
  expect(await getServiceImpact(pool, empty.id)).toMatchObject({
    source: { name: 'Пустой', team: null, archived: false },
    groups: [],
  });
});
