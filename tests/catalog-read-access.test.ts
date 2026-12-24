import { afterAll, beforeEach, expect, test } from 'vitest';
import {
  loadArchivePlan,
  loadCatalogSearch,
  loadChanges,
  loadEntityHistory,
  loadEntityRelationOptions,
} from '@/app/catalog/actions';
import HostingsPage from '@/app/hostings/page';
import { arrangeDiagram } from '@/app/products/diagram-actions';
import { arrangeServiceDiagram } from '@/app/services/diagram-actions';
import {
  entityMetadata,
  getPageEntity,
} from '@/components/catalog/page-metadata';
import { revokeSession, tokenHash } from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { createEntity } from '@/server/domain/catalog';
import { loginAs, setTestCookie } from './auth-fixtures';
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
test('metadata, loaders and read actions check the current session on every request', async () => {
  const ctx = { origin: 'import' as const };
  const product = await createEntity(
    pool,
    'Product',
    { name: 'Закрытый продукт' },
    ctx,
  );
  const service = await createEntity(
    pool,
    'Service',
    { name: 'Закрытый сервис', product_id: product.id },
    ctx,
  );
  const metadata = () =>
    entityMetadata('Service')({
      params: Promise.resolve({ slug: service.slug }),
      searchParams: Promise.resolve({ tab: 'history' }),
    });
  const actions = () =>
    Promise.all([
      loadCatalogSearch('Закрытый'),
      loadChanges({}),
      loadEntityHistory('Service', service.id, {}),
      loadArchivePlan('Service', service.id),
      loadEntityRelationOptions('Service'),
    ]);
  for (const mode of ['guest', 'expired', 'revoked']) {
    if (mode === 'guest') setTestCookie();
    else {
      const { token } = await loginAs(pool, 'reader');
      if (mode === 'expired')
        await pool.query(
          'UPDATE atlas_sessions SET rights_valid_until=now() WHERE token_hash=$1',
          [tokenHash(token)],
        );
      else await revokeSession(pool, token);
    }
    expect(await metadata()).toEqual({ title: 'Atlas' });
    await expect(
      HostingsPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow();
    for (const result of await actions())
      expect(result).toMatchObject({ ok: false, status: 401 });
    for (const promise of [
      () => getPageEntity('Service', service.slug),
      () => arrangeDiagram('production', product.id),
      () => arrangeServiceDiagram('production', service.id),
    ])
      await expect(promise()).rejects.toMatchObject({ status: 401 });
  }
  await loginAs(pool, 'reader');
  expect(await metadata()).toEqual({ title: 'Закрытый сервис · История' });
  for (const result of await actions()) expect(result.ok).toBe(true);
  await arrangeDiagram('production', product.id);
  await arrangeServiceDiagram('production', service.id);
  expect(
    (
      await pool.query(
        'SELECT (SELECT count(*) FROM diagrams)::int AS diagrams,(SELECT count(*) FROM diagram_nodes)::int AS nodes,(SELECT count(*) FROM audit_events)::int AS events',
      )
    ).rows[0],
  ).toEqual({ diagrams: 0, nodes: 0, events: 2 });
});
