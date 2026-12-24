import { afterAll, beforeEach, expect, test } from 'vitest';
import { saveArchitecture } from '@/app/architecture/actions';
import { entityOperation, saveEntity } from '@/app/catalog/actions';
import { saveDiagram } from '@/app/products/diagram-actions';
import { saveServiceDiagram } from '@/app/services/diagram-actions';
import { revokeSession, tokenHash } from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { loginAs } from './auth-fixtures';

const pool = createPool('TEST_DATABASE_URL');
beforeEach(async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await applyMigrations(pool);
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
});
test('every web mutation checks editor rights before touching the catalog', async () => {
  const snapshot = async () => {
    const tables = [
      'catalog_objects',
      'graph_edges',
      'external_keys',
      'diagrams',
      'diagram_nodes',
      'audit_events',
    ];
    return Promise.all(
      tables.map(
        async (t) =>
          (
            await pool.query(
              `SELECT to_jsonb(t) AS value FROM ${t} t ORDER BY 1`,
            )
          ).rows,
      ),
    );
  };
  const initial = await snapshot();
  for (const kind of ['reader', 'expired', 'revoked']) {
    const { token } = await loginAs(
      pool,
      kind === 'reader' ? 'reader' : 'editor',
    );
    if (kind === 'expired')
      await pool.query(
        'UPDATE atlas_sessions SET rights_valid_until=now() WHERE token_hash=$1',
        [tokenHash(token)],
      );
    if (kind === 'revoked') await revokeSession(pool, token);
    const input = {
      name: 'Изменить',
      expected_revision: 1,
      needs_attention: true,
      external_keys: [],
      dependencies: [],
    };
    const layout = { positions: {}, viewport: { x: 0, y: 0, zoom: 1 } };
    const id = crypto.randomUUID();
    const results = await Promise.all([
      saveEntity('Service', null, input),
      saveEntity('Service', id, input),
      ...['archive', 'restore', 'revert'].map((a) =>
        entityOperation('Service', id, a, input),
      ),
      saveDiagram('production', id, 0, layout),
      saveServiceDiagram('production', id, 0, layout),
      saveArchitecture(0, layout),
    ]);
    for (const result of results)
      expect(result).toMatchObject({
        ok: false,
        status: kind === 'reader' ? 403 : 401,
      });
    expect(await snapshot()).toEqual(initial);
  }
});
