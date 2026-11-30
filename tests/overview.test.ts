import { afterAll, beforeEach, expect, test } from 'vitest';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  readOverviewCounts,
  readRecentCatalogChanges,
} from '@/server/db/overview';
import {
  createEntity,
  operateEntity,
  updateEntity,
} from '@/server/domain/catalog';
import { clearCatalog, testEditor } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');

beforeEach(async () => {
  await applyMigrations(pool);
  await clearCatalog(pool);
});
afterAll(() => pool.end());

test('overview counts current objects and previews the latest open attention marks', async () => {
  expect(await readOverviewCounts(pool)).toEqual({ counts: {}, attention: [] });
  const context = await testEditor(pool);
  const fields = {
    needs_attention: true,
    attention_note: 'Уточнить владельца',
  };
  const archived = await createEntity(
    pool,
    'Team',
    { ...fields, name: 'Архив' },
    context,
  );
  await operateEntity(
    pool,
    'Team',
    archived.id,
    'archive',
    { expected_revision: archived.revision },
    context,
  );
  await createEntity(pool, 'Team', { name: 'Без отметки' }, context);
  await createEntity(
    pool,
    'Team',
    { ...fields, name: 'Старая отметка' },
    context,
  );
  const first = await createEntity(
    pool,
    'Product',
    { ...fields, name: 'Продукт' },
    context,
  );
  const second = await createEntity(
    pool,
    'Team',
    { ...fields, name: 'Команда поддержки' },
    context,
  );
  const third = await createEntity(
    pool,
    'Organization',
    { ...fields, name: 'Организация' },
    context,
  );

  const { counts, attention } = await readOverviewCounts(pool);
  expect(counts).toEqual({
    Team: { total: 3, attention_total: 2 },
    Product: { total: 1, attention_total: 1 },
    Organization: { total: 1, attention_total: 1 },
  });
  expect(attention.map(({ id }) => id)).toEqual([
    third.id,
    second.id,
    first.id,
  ]);
  expect(attention[0].attention_note).toBe(fields.attention_note);
});

test('recent changes are bounded and resolve the current slug even for older events', async () => {
  expect(await readRecentCatalogChanges(pool)).toEqual([]);
  const context = await testEditor(pool);
  for (const n of [1, 2, 3, 4]) {
    await createEntity(pool, 'Team', { name: `Команда ${n}` }, context);
  }
  const team = await createEntity(
    pool,
    'Team',
    { name: 'Прежнее имя', slug: 'old-name' },
    context,
  );
  await updateEntity(
    pool,
    'Team',
    team.id,
    {
      name: 'Новое имя',
      slug: 'new-name',
      expected_revision: team.revision,
    },
    context,
  );

  const events = await readRecentCatalogChanges(pool);
  expect(events).toHaveLength(5);
  expect(events[0]).toMatchObject({
    action: 'update',
    changed_fields: expect.arrayContaining(['name', 'slug']),
    name: 'Новое имя',
    slug: 'new-name',
    actor_label: context.actor_label,
  });
  expect(events[1]).toMatchObject({
    action: 'create',
    name: 'Прежнее имя',
    slug: 'new-name',
  });
  expect(events[4].name).toBe('Команда 2');
});
