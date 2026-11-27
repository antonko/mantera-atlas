import { afterAll, beforeEach, expect, test } from 'vitest';
import { saveEntity } from '@/app/catalog/actions';
import { readSession } from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  getEntityHistory,
  listChanges,
  updateEntity,
} from '@/server/domain/catalog';
import { loginAs } from './auth-fixtures';
import { clearCatalog } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');
beforeEach(async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await applyMigrations(pool);
  await clearCatalog(pool);
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
});
test('verified identity persists across rename and concurrent login, names can coincide', async () => {
  const identity = {
    issuer: 'idp',
    subject: `employee-${crypto.randomUUID()}`,
    name: 'Анна',
  };
  const sessions = await Promise.all([
    loginAs(pool, 'editor', identity),
    loginAs(pool, 'editor', identity),
  ]);
  const [a, b] = await Promise.all(
    sessions.map((s) => readSession(pool, s.token)),
  );
  expect(b.id).toBe(a.id);
  const created = await saveEntity('Team', null, { name: 'Команда' });
  if (!created.ok) throw new Error(created.error.message);
  const id = created.value.id;
  await loginAs(pool, 'editor', { ...identity, name: 'Новое имя' });
  expect(
    await saveEntity('Team', id, {
      name: 'Вторая версия',
      expected_revision: 1,
    }),
  ).toMatchObject({ ok: true });
  const other = await loginAs(pool, 'editor', {
    ...identity,
    subject: identity.subject.toUpperCase(),
    name: 'Новое имя',
  });
  const second = await readSession(pool, other.token);
  expect(second.id).not.toBe(a.id);
  expect(
    await saveEntity('Team', id, {
      name: 'Третья версия',
      expected_revision: 2,
    }),
  ).toMatchObject({ ok: true });
  expect(
    await saveEntity('Team', id, { name: 'Конфликт', expected_revision: 2 }),
  ).toMatchObject({ status: 409 });
  expect(
    await saveEntity('Team', id, {
      name: 'Подмена',
      expected_revision: 3,
      actor_user_id: a.id,
    }),
  ).toMatchObject({ status: 400 });
  await expect(
    updateEntity(
      pool,
      'Team',
      id,
      { name: 'Ошибка аудита', expected_revision: 3 },
      {
        origin: 'web',
        actor_user_id: crypto.randomUUID(),
        actor_label: 'Подмена',
      },
    ),
  ).rejects.toThrow();
  for (const page of [
    await getEntityHistory(pool, 'Team', id),
    await listChanges(pool, { object_id: id }),
  ]) {
    expect(
      page.items.map((e) => [
        e.revision,
        e.actor_user_id,
        e.actor_label,
        e.origin,
      ]),
    ).toEqual([
      [3, second.id, 'Новое имя', 'web'],
      [2, a.id, 'Новое имя', 'web'],
      [1, a.id, 'Анна', 'web'],
    ]);
  }
  expect(
    (await pool.query('SELECT name,revision FROM teams WHERE id=$1', [id]))
      .rows[0],
  ).toEqual({ name: 'Третья версия', revision: 3 });
});
