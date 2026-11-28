import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/chat/route';
import type { ChatProposal, ChatRequest } from '@/chat/contract';
import { readSession, revokeSession, sessionMarker } from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { createEntity, getEntity, updateEntity } from '@/server/domain/catalog';
import { loginAs, setTestCookie } from './auth-fixtures';
import { callTool, clearCatalog, testEditor } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');
const origin = 'https://atlas.test';
let token: string;
beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', process.env.TEST_DATABASE_URL);
  vi.stubEnv('ATLAS_ORIGIN', origin);
  await applyMigrations(pool);
  await clearCatalog(pool);
  ({ token } = await loginAs(pool));
});
afterEach(() => {
  vi.unstubAllEnvs();
  setTestCookie();
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
});
async function send(
  request:
    | Omit<Extract<ChatRequest, { kind: 'message' }>, 'session' | 'history'>
    | { id: string; kind: 'status' }
    | { id: string; kind: 'execute' | 'cancel'; proposal: ChatProposal },
) {
  return POST(
    new Request(`${origin}/api/chat`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...request, session: sessionMarker(token) }),
    }),
  );
}
async function prepare() {
  const actor = await testEditor(pool);
  const object = await createEntity(
    pool,
    'Service',
    {
      name: 'Ревизии чата',
      description: 'Сохраняем соседнее поле',
    },
    actor,
  );
  const id = crypto.randomUUID();
  const response = await send({
    kind: 'message',
    id,
    text: 'Поставь этому сервису отметку «Требует внимания» с причиной «Проверить владельца».',
    context: {
      section: '/services',
      object: { type: 'Service', id: object.id },
    },
  });
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.kind).toBe('proposal');
  return { actor, object, id, proposal: body.proposal as ChatProposal };
}

test('writes once with confirmed audit and keeps the original receipt after delivery is lost', async () => {
  const { id, proposal, object } = await prepare();
  const user = await readSession(pool, token);
  const vote = { id, kind: 'execute', proposal } as const;
  const [first, second] = await Promise.all([send(vote), send(vote)]);
  expect(first.status).toBe(200);
  expect(second.status).toBe(200);
  const saved = await second.json();
  expect(saved).toMatchObject({
    kind: 'saved',
    objects: [{ id: object.id, revision: 2 }],
  });
  expect(await (await send({ id, kind: 'status' })).json()).toEqual(saved);
  expect(await getEntity(pool, 'Service', object.id)).toMatchObject({
    revision: 2,
    needs_attention: true,
    attention_note: 'Проверить владельца',
    description: object.description,
  });
  const audit = await pool.query(
    'SELECT origin, actor_user_id, changed_fields FROM audit_events WHERE object_id=$1 AND revision=2',
    [object.id],
  );
  expect(audit.rows).toEqual([
    {
      origin: 'chat',
      actor_user_id: user?.id,
      changed_fields: expect.arrayContaining([
        'needs_attention',
        'attention_note',
      ]),
    },
  ]);
  await revokeSession(pool, token);
  expect((await send({ id, kind: 'status' })).status).toBe(401);
  expect(
    (await pool.query('SELECT 1 FROM chat_receipts WHERE request_id=$1', [id]))
      .rowCount,
  ).toBe(0);
});

test('detects tampering and replays a conflict with fresh state', async () => {
  const { object, actor, id, proposal } = await prepare();
  expect(
    (
      await send({
        id,
        kind: 'execute',
        proposal: { ...proposal, consequences: 'Другое действие' },
      })
    ).status,
  ).toBe(400);
  await updateEntity(
    pool,
    'Service',
    object.id,
    {
      name: 'Свежее название',
      slug: object.slug,
      expected_revision: 1,
    },
    actor,
  );
  const vote = { id, kind: 'execute', proposal } as const;
  expect((await send(vote)).status).toBe(409);
  expect(await (await send({ id, kind: 'status' })).json()).toMatchObject({
    kind: 'conflict',
    code: 'REVISION_CONFLICT',
    objects: [{ state: 'available', revision: 2, name: 'Свежее название' }],
  });
  const replay = await send(vote);
  expect(replay.status).toBe(409);
  expect(await replay.json()).toMatchObject({
    kind: 'conflict',
    code: 'REVISION_CONFLICT',
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE services IN ACCESS EXCLUSIVE MODE');
    const failedRead = await send({ id, kind: 'status' });
    expect(failedRead.status).toBe(409);
    expect(await failedRead.json()).toEqual({
      kind: 'conflict',
      code: 'REVISION_CONFLICT',
      objects: [{ state: 'read_error' }],
    });
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  await pool.query('DELETE FROM services WHERE id=$1', [object.id]);
  expect(await (await send({ id, kind: 'status' })).json()).toEqual({
    kind: 'conflict',
    code: 'REVISION_CONFLICT',
    objects: [{ state: 'unavailable' }],
  });
});

test('cancel protects against a later execute and another session cannot use the proposal', async () => {
  const { id, proposal, object } = await prepare();
  expect(await (await send({ id, kind: 'cancel', proposal })).json()).toEqual({
    kind: 'cancelled',
  });
  expect(await (await send({ id, kind: 'execute', proposal })).json()).toEqual({
    kind: 'cancelled',
  });
  ({ token } = await loginAs(pool));
  expect(await (await send({ id, kind: 'status' })).json()).toEqual({
    kind: 'unknown',
  });
  expect((await send({ id, kind: 'execute', proposal })).status).toBe(400);
  expect((await getEntity(pool, 'Service', object.id)).revision).toBe(1);
});

async function propose(text: string, id: string, object?: { id: string }) {
  const response = await send({
    id,
    kind: 'message',
    text,
    context: {
      section: '/services',
      ...(object
        ? { object: { type: 'Service' as const, id: object.id } }
        : {}),
    },
  });
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.kind).toBe('proposal');
  return body.proposal as ChatProposal;
}

test('archives, restores and rolls back only signed proposals', async () => {
  const actor = await testEditor(pool);
  const object = await createEntity(
    pool,
    'Service',
    { name: 'Архивируемый' },
    actor,
  );
  await updateEntity(
    pool,
    'Service',
    object.id,
    {
      name: 'Обновлённый',
      slug: object.slug,
      expected_revision: 1,
    },
    actor,
  );
  for (const [text, expected] of [
    ['Архивируй этот сервис', { archived_at: expect.any(String), revision: 3 }],
    ['Восстанови этот сервис', { archived_at: null, revision: 4 }],
    ['Откати этот сервис до версии 1', { name: object.name, revision: 5 }],
  ] as const) {
    const id = crypto.randomUUID();
    const proposal = await propose(text, id, object);
    expect(proposal.confirmation).toBe(true);
    const response = await send({ kind: 'execute', id, proposal });
    expect(await response.json()).toMatchObject({ kind: 'saved' });
    expect(await getEntity(pool, 'Service', object.id)).toMatchObject(expected);
  }
});

test('applies a package atomically, reports a stale plan and records an unchanged package', async () => {
  const actor = await testEditor(pool);
  const object = await createEntity(
    pool,
    'Service',
    { name: 'Пакет', slug: 'batch-existing' },
    actor,
  );
  const text =
    'Примени пакет {"objects":[{"object_type":"Service","slug":"batch-existing","fields":{"description":"Из пакета"}},{"object_type":"Team","slug":"batch-owner","fields":{"name":"Команда пакета"}}]}';
  const staleId = crypto.randomUUID();
  const stale = await propose(text, staleId);
  await updateEntity(
    pool,
    'Service',
    object.id,
    {
      name: object.name,
      slug: object.slug,
      description: 'Из формы',
      expected_revision: 1,
    },
    actor,
  );
  const conflict = await send({
    kind: 'execute',
    id: staleId,
    proposal: stale,
  });
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({
    kind: 'refused',
    code: 'PLAN_CHANGED',
  });
  expect(
    (await pool.query("SELECT 1 FROM teams WHERE slug='batch-owner'")).rowCount,
  ).toBe(0);

  const id = crypto.randomUUID();
  const proposal = await propose(text, id);
  expect(proposal.confirmation).toBe(true);
  const response = await send({ kind: 'execute', id, proposal });
  const receipt = await response.json();
  expect(receipt).toMatchObject({
    kind: 'saved',
    objects: [expect.anything(), expect.anything()],
  });
  const audit = await pool.query(
    'SELECT origin FROM audit_events WHERE transaction_id=$1',
    [receipt.transaction_id],
  );
  expect(audit.rows).toEqual([{ origin: 'chat' }, { origin: 'chat' }]);

  const unchangedId = crypto.randomUUID();
  const unchanged = await propose(text, unchangedId);
  const noop = await send({
    kind: 'execute',
    id: unchangedId,
    proposal: unchanged,
  });
  expect(await noop.json()).toEqual({
    kind: 'saved',
    objects: [],
    transaction_id: null,
  });
  expect(
    await (await send({ kind: 'status', id: unchangedId })).json(),
  ).toEqual({
    kind: 'saved',
    objects: [],
    transaction_id: null,
  });
});

test('an error storing the receipt rolls back the catalog and audit together', async () => {
  const { object, id, proposal } = await prepare();
  // The constraint only affects the synthetic action under test.
  await pool.query(
    `ALTER TABLE chat_receipts ADD CONSTRAINT chat_test_abort CHECK (state <> 'saved' OR request_id <> '${id}'::uuid)`,
  );
  try {
    const response = await send({ kind: 'execute', id, proposal });
    expect(response.status).toBe(503);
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
    expect(await (await send({ kind: 'status', id })).json()).toEqual({
      kind: 'unknown',
    });
  } finally {
    await pool.query(
      'ALTER TABLE chat_receipts DROP CONSTRAINT chat_test_abort',
    );
  }
  expect(
    await (await send({ kind: 'execute', id, proposal })).json(),
  ).toMatchObject({ kind: 'saved' });
});

test('MCP and chat preserve the same domain validation for invalid links', async () => {
  const actor = await testEditor(pool);
  const object = await createEntity(
    pool,
    'Service',
    { name: 'Сопоставление' },
    actor,
  );
  const dependencies = [{ depends_on_service_id: object.id, required: true }];
  const mcpResult = await callTool<{ error: { code: string } }>(
    'update_service',
    {
      id: object.id,
      name: object.name,
      slug: object.slug,
      expected_revision: 1,
      dependencies,
    },
  );
  expect(mcpResult.ok).toBe(false);
  expect(mcpResult.data.error.code).toBe('INVALID_RELATION');
  const id = crypto.randomUUID();
  const proposal = await propose(
    `Измени «${object.slug}» ${JSON.stringify({ dependencies })}`,
    id,
  );
  const response = await send({ kind: 'execute', id, proposal });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    kind: 'refused',
    code: mcpResult.data.error.code,
  });
  expect(await getEntity(pool, 'Service', object.id)).toMatchObject({
    revision: 1,
    dependencies: [],
  });
});
