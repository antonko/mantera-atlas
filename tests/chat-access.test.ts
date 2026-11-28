import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/chat/route';
import type { ChatProposal } from '@/chat/contract';
import { signProposal } from '@/server/chat/proposal';
import {
  readSession,
  revokeSession,
  sessionMarker,
  tokenHash,
} from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { createEntity, getEntity } from '@/server/domain/catalog';
import {
  catalogOperations,
  executeCatalogOperation,
} from '@/server/domain/catalog-operations';
import { loginAs, setTestCookie } from './auth-fixtures';
import { clearCatalog, testEditor } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');
const origin = 'https://atlas.test';

beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', process.env.TEST_DATABASE_URL);
  vi.stubEnv('ATLAS_ORIGIN', origin);
  await applyMigrations(pool);
  await clearCatalog(pool);
});
afterEach(() => {
  setTestCookie();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
});

async function send(token: string, body: Record<string, unknown>) {
  return POST(
    new Request(`${origin}/api/chat`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, session: sessionMarker(token) }),
    }),
  );
}

test('reader cannot execute any write operation even with a signed test proposal', async () => {
  const { token } = await loginAs(pool, 'reader');
  const writers = catalogOperations.filter((op) => op.access === 'editor');
  expect(writers).toHaveLength(51);
  for (const operation of writers) {
    await expect(
      executeCatalogOperation<unknown>(pool, operation, {}, () =>
        readSession(pool, token),
      ),
    ).rejects.toMatchObject({ status: 403 });
    const id = crypto.randomUUID();
    const proposal = signProposal(token, {
      id,
      operation: operation.name,
      arguments: {},
      revisions: [],
      consequences: 'Синтетическая проверка права',
      confirmation: true,
    });
    const response = await send(token, { kind: 'execute', id, proposal });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      kind: 'refused',
      code: 'FORBIDDEN',
    });
  }
  expect((await pool.query('SELECT 1 FROM audit_events')).rowCount).toBe(0);
});

test('checks the current session before preparation and again after it', async () => {
  const object = await createEntity(
    pool,
    'Service',
    { name: 'Доступ' },
    await testEditor(pool),
  );
  const { token } = await loginAs(pool);
  const id = crypto.randomUUID();
  const message = {
    id,
    kind: 'message',
    text: 'Поставь этому сервису отметку «Требует внимания».',
    context: {
      section: '/services',
      object: { type: 'Service', id: object.id },
    },
  };
  const prepared = await send(token, message);
  expect(prepared.status).toBe(200);
  const proposal = (await prepared.json()).proposal as ChatProposal;
  expect(proposal).toBeTruthy();
  const vote = { id, kind: 'execute', proposal };

  await pool.query(
    "UPDATE atlas_sessions SET access_level='reader' WHERE token_hash=$1",
    [tokenHash(token)],
  );
  expect(
    (await send(token, { ...message, id: crypto.randomUUID() })).status,
  ).toBe(403);
  expect(
    (
      await send(token, {
        ...message,
        role: 'editor',
        author: 'Другой сотрудник',
      })
    ).status,
  ).toBe(400);
  expect((await send(token, vote)).status).toBe(403);

  await pool.query(
    "UPDATE atlas_sessions SET access_level='editor',rights_valid_until=clock_timestamp()-interval '1 second' WHERE token_hash=$1",
    [tokenHash(token)],
  );
  expect((await send(token, vote)).status).toBe(401);
  await revokeSession(pool, token);
  expect((await send(token, vote)).status).toBe(401);
  expect(await getEntity(pool, 'Service', object.id)).toMatchObject({
    revision: 1,
    needs_attention: false,
  });
  expect(
    (
      await pool.query('SELECT 1 FROM audit_events WHERE object_id=$1', [
        object.id,
      ])
    ).rowCount,
  ).toBe(1);
});
