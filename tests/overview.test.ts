import { afterAll, beforeEach, expect, test } from 'vitest';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  readOverviewCounts,
  readRecentlyChangedObjects,
} from '@/server/db/overview';
import {
  createEntity,
  operateEntity,
  previewArchive,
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
  expect(await readOverviewCounts(pool)).toEqual({
    counts: { Environment: { total: 1, attention_total: 0 } },
    attention: [],
  });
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
    {
      plan_id: (await previewArchive(pool, 'Team', archived.id)).plan_id,
      expected_revision: archived.revision,
    },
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
    Environment: { total: 1, attention_total: 0 },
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

test('recently changed objects are unique, ordered by latest event, and use current names and slugs', async () => {
  expect(await readRecentlyChangedObjects(pool)).toEqual([]);
  const context = await testEditor(pool);
  const team = await createEntity(
    pool,
    'Team',
    { name: 'Прежнее имя', slug: 'old-name' },
    context,
  );
  for (const n of [1, 2, 3, 4, 5]) {
    await createEntity(pool, 'Team', { name: `Команда ${n}` }, context);
  }
  const renamed = await updateEntity(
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
  await updateEntity(
    pool,
    'Team',
    team.id,
    {
      name: renamed.name,
      description: 'Дополнительная правка',
      expected_revision: renamed.revision,
    },
    context,
  );

  const objects = await readRecentlyChangedObjects(pool);
  expect(objects.map(({ name }) => name)).toEqual([
    'Новое имя',
    'Команда 5',
    'Команда 4',
    'Команда 3',
    'Команда 2',
  ]);
  expect(objects[0]).toMatchObject({
    id: team.id,
    name: 'Новое имя',
    slug: 'new-name',
    actor_label: context.actor_label,
  });
});
