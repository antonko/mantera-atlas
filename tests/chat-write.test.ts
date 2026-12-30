import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/chat/route';
import type { ChatProposal, ChatRequest } from '@/chat/contract';
import {
  acceptIdentity,
  readSession,
  revokeSession,
  sessionMarker,
  tokenHash,
} from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createEntity,
  getEntity,
  operateEntity,
  previewArchive,
  updateEntity,
} from '@/server/domain/catalog';
import { attempt, loginAs, setTestCookie } from './auth-fixtures';
import { callTool, clearCatalog, testEditor } from './catalog-fixtures';
import { chatProvider } from './chat-provider';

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
  vi.unstubAllGlobals();
  setTestCookie();
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
});
async function send(
  request:
    | (Omit<Extract<ChatRequest, { kind: 'message' }>, 'session' | 'history'> &
        Partial<Pick<Extract<ChatRequest, { kind: 'message' }>, 'history'>>)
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
  editModel({
    action: 'patch',
    type: 'Service',
    target: 'current',
    fields: { needs_attention: true, attention_note: 'Проверить владельца' },
  });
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
  await pool.query(
    "UPDATE atlas_sessions SET rights_valid_until=clock_timestamp()-interval '1 second' WHERE token_hash=$1",
    [tokenHash(token)],
  );
  expect(await (await send({ id, kind: 'status' })).json()).toMatchObject({
    kind: 'refresh_required',
  });
  await acceptIdentity(
    pool,
    await attempt(pool, token),
    { issuer: 'test', subject: 'editor', name: 'Тестовый редактор' },
    'reader',
    Date.now() / 1000 + 300,
    token,
  );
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

const renameShop = 'Измени название продукта SHOP, пустьбудет SHOP Best';
const selectedName = {
  action: 'patch',
  type: 'Product',
  target: 'SHOP',
  fields: { name: 'SHOP Best' },
};

function editModel(edit: unknown = selectedName) {
  return chatProvider({
    name: 'prepare_change',
    input: { candidate: JSON.stringify(edit) },
  });
}

test('renames the explicitly named product from a sentence and only patches the requested field', async () => {
  const actor = await testEditor(pool);
  const shop = await createEntity(
    pool,
    'Product',
    { name: 'SHOP', description: 'Keep this' },
    actor,
  );
  const other = await createEntity(pool, 'Service', { name: 'SHOP' }, actor);
  const fetch = editModel();
  const id = crypto.randomUUID();
  const response = await send({
    kind: 'message',
    id,
    text: renameShop,
    context: {
      section: '/services',
      object: { type: 'Service', id: other.id },
    },
    history: [
      { role: 'user', text: 'Предыдущие реплики не являются поручением' },
    ],
  });
  expect(response.status).toBe(200);
  const { proposal } = await response.json();
  expect(proposal).toMatchObject({
    operation: 'update_product',
    confirmation: true,
    consequences: [
      {
        title: 'Продукт · «SHOP» (shop)',
        rows: [{ field: 'Название', before: 'SHOP', after: 'SHOP Best' }],
      },
    ],
    arguments: {
      id: shop.id,
      expected_revision: 1,
      fields: { name: 'SHOP Best' },
    },
  });
  const modelBody = JSON.parse(String(fetch.mock.calls[0][1].body));
  expect(JSON.parse(modelBody.messages.at(-1).content).text).toBe(renameShop);
  expect(
    await (await send({ kind: 'execute', id, proposal })).json(),
  ).toMatchObject({
    kind: 'saved',
    objects: [{ type: 'Product', id: shop.id, revision: 2 }],
  });
  expect(await getEntity(pool, 'Product', shop.id)).toMatchObject({
    name: 'SHOP Best',
    slug: shop.slug,
    description: shop.description,
  });
  expect((await getEntity(pool, 'Service', other.id)).revision).toBe(1);
  expect(
    (
      await pool.query(
        'SELECT changed_fields FROM audit_events WHERE object_id=$1 AND revision=2',
        [shop.id],
      )
    ).rows,
  ).toEqual([{ changed_fields: ['name'] }]);
});

test('explains an invalid slug and proposes both changes after the user accepts the correction', async () => {
  const actor = await testEditor(pool);
  const shop = await createEntity(pool, 'Product', { name: 'SHOP' }, actor);
  const context = {
    section: '/products',
    object: { type: 'Product', id: shop.id },
  } as const;
  const change = { ...selectedName, target: 'current' };
  const text = 'Измени название этого продукта на ТЕСТ и slug на TEST';
  editModel({ ...change, fields: { name: 'ТЕСТ', slug: 'TEST' } });
  const clarification = await (
    await send({ kind: 'message', id: crypto.randomUUID(), text, context })
  ).json();
  expect(clarification).toEqual({
    kind: 'clarification',
    text: expect.stringMatching(
      /`slug`.*строчные латинские буквы.*Использовать `test`\?/,
    ),
  });

  const fields = { name: 'ТЕСТ', slug: 'test' };
  const fetch = editModel({ ...change, fields });
  const id = crypto.randomUUID();
  const history = [
    { role: 'user' as const, text },
    { role: 'assistant' as const, text: clarification.text },
  ];
  const result = await (
    await send({ kind: 'message', id, text: 'Да', context, history })
  ).json();
  const modelBody = JSON.parse(String(fetch.mock.calls[0][1].body));
  expect(JSON.parse(modelBody.messages.at(-1).content)).toMatchObject({
    text: 'Да',
    history,
  });
  expect(result).toMatchObject({
    kind: 'proposal',
    proposal: {
      confirmation: true,
      arguments: { id: shop.id, fields },
      consequences: [
        {
          title: 'Продукт · «SHOP» (shop)',
          rows: [
            { field: 'Название', before: 'SHOP', after: 'ТЕСТ' },
            { field: 'Slug', before: 'shop', after: 'test' },
          ],
        },
      ],
    },
  });
  expect(await getEntity(pool, 'Product', shop.id)).toMatchObject({
    name: 'SHOP',
    slug: 'shop',
    revision: 1,
  });
  expect(
    await (
      await send({ kind: 'execute', id, proposal: result.proposal })
    ).json(),
  ).toMatchObject({ kind: 'saved' });
  expect(await getEntity(pool, 'Product', shop.id)).toMatchObject({
    ...fields,
    revision: 2,
  });
});

test('reports validation errors for multiple catalog fields and nested values', async () => {
  editModel({
    action: 'create',
    type: 'Product',
    fields: { name: '', links: [{ url: 'invalid' }] },
  });
  const result = await (
    await send({
      kind: 'message',
      id: crypto.randomUUID(),
      text: 'Создай продукт с пустым названием и некорректной ссылкой',
      context: { section: '/products' },
    })
  ).json();
  expect(result.kind).toBe('clarification');
  expect(result.text).toContain('`name` — Укажите название');
  expect(result.text).toContain('`links.0.url`');
  expect(result.draft).toBeUndefined();
});

test('proposes a name derived from the open server and waits for confirmation', async () => {
  const actor = await testEditor(pool);
  const host = await createEntity(pool, 'Host', { name: 'SHOP API 01' }, actor);
  async function request() {
    chatProvider({
      name: 'prepare_change',
      input: {
        candidate: JSON.stringify({
          action: 'patch',
          type: 'Host',
          target: 'current',
          fields: { name: 'SHOP API' },
        }),
      },
    });
    const id = crypto.randomUUID();
    const response = await send({
      kind: 'message',
      id,
      text: 'измени название, убери цифры',
      context: { section: '/hosts', object: { type: 'Host', id: host.id } },
    });
    const result = await response.json();
    expect(result).toMatchObject({
      kind: 'proposal',
      proposal: {
        confirmation: true,
        consequences: [
          {
            rows: [
              { field: 'Название', before: 'SHOP API 01', after: 'SHOP API' },
            ],
          },
        ],
        arguments: {
          id: host.id,
          expected_revision: 1,
          fields: { name: 'SHOP API' },
        },
      },
    });
    expect(await getEntity(pool, 'Host', host.id)).toMatchObject({
      name: 'SHOP API 01',
      revision: 1,
    });
    return { id, proposal: result.proposal as ChatProposal };
  }
  const first = await request();
  expect((await send({ kind: 'cancel', ...first })).status).toBe(200);
  const second = await request();
  expect((await send({ kind: 'execute', ...second })).status).toBe(200);
  expect(await getEntity(pool, 'Host', host.id)).toMatchObject({
    name: 'SHOP API',
    slug: host.slug,
    revision: 2,
  });
});

test('rejects ambiguous targets and enforces current write access and revision', async () => {
  const actor = await testEditor(pool);
  const shop = await createEntity(pool, 'Product', { name: 'SHOP' }, actor);
  const other = await createEntity(pool, 'Product', { name: 'OPERA' }, actor);
  async function request(text: string, edit = selectedName) {
    editModel(edit);
    return send({
      kind: 'message',
      id: crypto.randomUUID(),
      context: { section: '/products' },
      text,
    });
  }
  const duplicate = await createEntity(
    pool,
    'Product',
    { name: 'SHOP', slug: 'shop-other' },
    actor,
  );
  expect(await (await request(renameShop)).json()).toMatchObject({
    kind: 'clarification',
    text: expect.stringContaining(duplicate.slug),
  });
  ({ token } = await loginAs(pool, 'reader'));
  expect((await request(renameShop)).status).toBe(403);
  ({ token } = await loginAs(pool, 'editor'));
  const text = `Переименуй продукт ${shop.id} в «SHOP Best»`;
  const { proposal } = await (
    await request(text, {
      ...selectedName,
      target: shop.id,
    })
  ).json();
  expect(proposal).toBeDefined();
  await updateEntity(
    pool,
    'Product',
    shop.id,
    {
      name: 'SHOP',
      slug: shop.slug,
      description: 'Newer',
      expected_revision: 1,
    },
    actor,
  );
  expect(
    (await send({ kind: 'execute', id: proposal.id, proposal })).status,
  ).toBe(409);
  expect(await getEntity(pool, 'Product', shop.id)).toMatchObject({
    name: 'SHOP',
    description: 'Newer',
    revision: 2,
  });
  expect((await getEntity(pool, 'Product', other.id)).revision).toBe(1);
  expect((await getEntity(pool, 'Product', duplicate.id)).revision).toBe(1);
});

test('detects tampering and replays a conflict with fresh state', async () => {
  const { object, actor, id, proposal } = await prepare();
  assert(Array.isArray(proposal.consequences));
  const consequences = structuredClone(proposal.consequences);
  consequences[0].rows[0].after = 'Другое значение';
  expect(
    (
      await send({
        id,
        kind: 'execute',
        proposal: { ...proposal, consequences },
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
  await pool.query('DELETE FROM service_environments WHERE service_id=$1', [
    object.id,
  ]);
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

async function propose(
  text: string,
  id: string,
  candidate: unknown,
  object?: { id: string },
) {
  editModel(candidate);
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

test('returns an unsupported deletion attempt to the model for explanation', async () => {
  const actor = await testEditor(pool);
  const host = await createEntity(pool, 'Host', { name: 'SHOP API' }, actor);
  const answer =
    'Физическое удаление недоступно. Могу предложить снять связи и затем архивировать сервер.';
  const provider = chatProvider(
    {
      name: 'prepare_change',
      input: {
        candidate: JSON.stringify({
          action: 'delete',
          type: 'Host',
          target: 'current',
        }),
      },
    },
    answer,
  );
  const response = await send({
    kind: 'message',
    id: crypto.randomUUID(),
    text: 'Удали этот сервер вообще, а всё, что от него зависит, оставь без связи с сервером',
    context: { section: '/hosts', object: { type: 'Host', id: host.id } },
  });
  expect(await response.json()).toMatchObject({ kind: 'answer', text: answer });
  expect(String(provider.mock.calls[1][1].body)).toContain(
    'Неподдерживаемые параметры',
  );
  expect(await getEntity(pool, 'Host', host.id)).toMatchObject({
    revision: 1,
    archived_at: null,
  });
});

test('chat edits the active namesake and restores the archived one by name', async () => {
  const actor = await testEditor(pool);
  const name = 'Двойник';
  const archived = await createEntity(
    pool,
    'Service',
    { name, slug: 'old-twin' },
    actor,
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
    actor,
  );
  const active = await createEntity(
    pool,
    'Service',
    { name, slug: 'new-twin' },
    actor,
  );
  for (const [text, change] of [
    [
      'Измени описание сервиса Двойник на Новое',
      { action: 'patch', fields: { description: 'Новое' } },
    ],
    ['Верни Двойник из архива', { action: 'restore' }],
  ] as const) {
    const id = crypto.randomUUID();
    const proposal = await propose(text, id, {
      ...change,
      type: 'Service',
      target: name,
    });
    expect(
      await (await send({ kind: 'execute', id, proposal })).json(),
    ).toMatchObject({ kind: 'saved' });
  }
  expect(await getEntity(pool, 'Service', active.id)).toMatchObject({
    description: 'Новое',
  });
  expect(await getEntity(pool, 'Service', archived.id)).toMatchObject({
    archived_at: null,
    revision: 3,
  });
});

test('Чат объясняет запрет архивирования базового и занятого окружений до подтверждения', async () => {
  const actor = await testEditor(pool);
  await createEntity(pool, 'Environment', { name: 'QA', slug: 'qa' }, actor);
  await createEntity(
    pool,
    'Service',
    { name: 'QA API', environment: 'qa' },
    actor,
  );
  for (const [target, text] of [
    ['production', 'нельзя архивировать'],
    ['qa', 'Сначала уберите окружение'],
  ] as const) {
    editModel({ action: 'archive', type: 'Environment', target });
    const response = await send({
      kind: 'message',
      id: crypto.randomUUID(),
      context: { section: '/environments' },
      text: 'Архивируй окружение ' + target,
    });
    expect(await response.json()).toMatchObject({
      kind: 'clarification',
      text: expect.stringContaining(text),
    });
  }
});
test('В плане архива различимы две связи одного сервиса в разных окружениях', async () => {
  const actor = await testEditor(pool);
  await createEntity(
    pool,
    'Environment',
    { name: 'Test', slug: 'test' },
    actor,
  );
  const target = await createEntity(
    pool,
    'Service',
    { name: 'Backend' },
    actor,
  );
  const dependency = { depends_on_service_id: target.id };
  const api = await createEntity(
    pool,
    'Service',
    { name: 'API', dependencies: [dependency] },
    actor,
  );
  await updateEntity(
    pool,
    'Service',
    api.id,
    {
      name: api.name,
      slug: api.slug,
      expected_revision: 1,
      environment: 'test',
      dependencies: [{ ...dependency, target_environment: 'production' }],
    },
    actor,
  );
  const id = crypto.randomUUID();
  const proposal = await propose('Архивируй Backend', id, {
    action: 'archive',
    type: 'Service',
    target: target.slug,
  });
  expect(proposal.consequences).toContain('(api) · production');
  expect(proposal.consequences).toContain('(api) · test → production');
  expect(proposal.arguments.plan_id).toBe(
    (await previewArchive(pool, 'Service', target.id)).plan_id,
  );
  expect(
    await (await send({ kind: 'execute', id, proposal })).json(),
  ).toMatchObject({ kind: 'saved' });
});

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
  for (const [text, action, expected, targetRevision] of [
    [
      'Архивируй этот сервис',
      'archive',
      { archived_at: expect.any(String), revision: 3 },
    ],
    ['Восстанови этот сервис', 'restore', { archived_at: null, revision: 4 }],
    [
      'Верни как было в первой версии',
      'revert',
      { name: object.name, revision: 5 },
      1,
    ],
  ] as const) {
    const id = crypto.randomUUID();
    const proposal = await propose(
      text,
      id,
      {
        action,
        type: 'Service',
        target: 'current',
        target_revision: targetRevision,
      },
      object,
    );
    expect(proposal.confirmation).toBe(true);
    const response = await send({ kind: 'execute', id, proposal });
    expect(await response.json()).toMatchObject({ kind: 'saved' });
    expect(await getEntity(pool, 'Service', object.id)).toMatchObject(expected);
  }
});

test.each(['apply_changes', 'batch_patch'])(
  'Подтверждение %s различает одинаковые правки в разных окружениях',
  async (action) => {
    const actor = await testEditor(pool);
    await createEntity(pool, 'Environment', { name: 'QA', slug: 'qa' }, actor);
    const api = await createEntity(
      pool,
      'Service',
      { name: 'API', web_exposure: 'public' },
      actor,
    );
    await updateEntity(
      pool,
      'Service',
      api.id,
      {
        name: api.name,
        slug: api.slug,
        expected_revision: 1,
        environment: 'qa',
        web_exposure: 'public',
      },
      actor,
    );
    const other = await createEntity(
      pool,
      'Service',
      { name: 'Другой' },
      actor,
    );
    const context = {
      section: '/services',
      object: { type: 'Service', id: api.id, environment: 'qa' },
    } as const;
    async function preparePlan(environment?: string) {
      const fields = {
        web_exposure: 'internal',
        ...(environment && { environment }),
      };
      editModel(
        action === 'apply_changes'
          ? {
              action,
              desired: {
                objects: [
                  { object_type: 'Service', slug: api.slug, fields },
                  {
                    object_type: 'Service',
                    slug: other.slug,
                    fields: { web_exposure: 'internal' },
                  },
                ],
              },
            }
          : {
              action,
              type: 'Service',
              targets: [api.slug, other.slug],
              fields,
            },
      );
      const response = await send({
        kind: 'message',
        id: crypto.randomUUID(),
        context,
        text: 'Сделай веб-доступ внутренним',
      });
      const body = await response.json();
      expect(body.kind).toBe('proposal');
      return body.proposal;
    }
    const production = await preparePlan('production');
    const qa = await preparePlan();
    expect(production.consequences[0].title).toContain(' · production · ');
    expect(qa.consequences[0].title).toContain(' · qa · ');
    expect(qa.consequences[1].title).toContain(' · production · ');
    expect(qa.arguments.objects[0].fields.environment).toBe('qa');
    expect(qa.consequences[0].rows).toEqual(production.consequences[0].rows);
    await updateEntity(
      pool,
      'Service',
      other.id,
      {
        name: other.name,
        slug: other.slug,
        expected_revision: 1,
        description: 'Параллельная правка',
      },
      actor,
    );
    const refreshed = await (
      await send({ kind: 'execute', id: qa.id, proposal: qa })
    ).json();
    expect(refreshed.proposal.consequences[0].title).toContain(' · qa · ');
    const { proposal } = refreshed;
    expect(
      await (await send({ kind: 'execute', id: proposal.id, proposal })).json(),
    ).toMatchObject({ kind: 'saved' });
    expect(await getEntity(pool, 'Service', api.id)).toMatchObject({
      environment: 'production',
      web_exposure: 'public',
      other_environments: [{ environment: 'qa', web_exposure: 'internal' }],
    });
  },
);

test('applies a package atomically, reports a stale plan and records an unchanged package', async () => {
  const actor = await testEditor(pool);
  const object = await createEntity(
    pool,
    'Service',
    { name: 'Пакет', slug: 'batch-existing' },
    actor,
  );
  const desired = {
    objects: [
      {
        object_type: 'Service',
        slug: 'batch-existing',
        fields: { description: 'Из пакета' },
      },
      {
        object_type: 'Team',
        slug: 'batch-owner',
        fields: { name: 'Команда пакета' },
      },
    ],
  };
  const text = 'Примени пакет изменений';
  const candidate = { action: 'apply_changes', desired };
  const staleId = crypto.randomUUID();
  const stale = await propose(text, staleId, candidate);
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
  expect(conflict.status).toBe(200);
  const refreshed = await conflict.json();
  expect(refreshed).toMatchObject({
    kind: 'proposal',
    proposal: { confirmation: true },
  });
  expect(refreshed.proposal.id).not.toBe(staleId);
  expect(refreshed.proposal.consequences).toContainEqual(
    expect.objectContaining({
      rows: [{ field: 'Описание', before: 'Из формы', after: 'Из пакета' }],
    }),
  );
  expect(await (await send({ kind: 'status', id: staleId })).json()).toEqual({
    kind: 'cancelled',
  });
  expect(
    (await pool.query("SELECT 1 FROM teams WHERE slug='batch-owner'")).rowCount,
  ).toBe(0);

  const id = crypto.randomUUID();
  const proposal = await propose(text, id, candidate);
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
  const unchanged = await propose(text, unchangedId, candidate);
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

test.each(['current', 'slug', 'id', 'name'] as const)(
  'Чат меняет только открытое окружение при выборе через %s',
  async (by) => {
    const actor = await testEditor(pool);
    await createEntity(
      pool,
      'Environment',
      { name: 'Стенд', slug: 'qa' },
      actor,
    );
    const api = await createEntity(
      pool,
      'Service',
      { name: 'API', web_exposure: 'public' },
      actor,
    );
    const updated = await callTool('update_service', {
      id: api.id,
      name: 'API',
      expected_revision: 1,
      environment: 'qa',
      web_exposure: 'no_http',
    });
    expect(updated.ok).toBe(true);
    editModel({
      action: 'patch',
      type: 'Service',
      target: by === 'current' ? by : api[by],
      fields: { web_exposure: 'internal' },
    });
    const id = crypto.randomUUID();
    const response = await send({
      kind: 'message',
      id,
      text: 'Измени веб-доступ текущего сервиса на внутренний',
      context: {
        section: '/services',
        object: { type: 'Service', id: api.id, environment: 'qa' },
      },
    });
    const { proposal } = await response.json();
    expect(proposal.consequences[0].title).toContain(' · qa');
    expect(proposal?.arguments.fields).toEqual({
      environment: 'qa',
      web_exposure: 'internal',
    });
    expect((await send({ kind: 'execute', id, proposal })).status).toBe(200);
    expect(
      (await callTool('get_service', { id: api.id, environment: 'qa' })).data,
    ).toMatchObject({ environment: 'qa', web_exposure: 'internal' });
    expect((await callTool('get_service', { id: api.id })).data).toMatchObject({
      environment: 'production',
      web_exposure: 'public',
    });
  },
);

test('Явное окружение важнее контекста, а другой сервис его не наследует', async () => {
  const actor = await testEditor(pool);
  const api = await createEntity(pool, 'Service', { name: 'API' }, actor);
  const worker = await createEntity(pool, 'Service', { name: 'Worker' }, actor);
  for (const target of [api.id, worker.id]) {
    editModel({
      action: 'patch',
      type: 'Service',
      target,
      fields: {
        web_exposure: 'internal',
        ...(target === api.id && { environment: 'production' }),
      },
    });
    const response = await send({
      kind: 'message',
      id: crypto.randomUUID(),
      text: 'Измени веб-доступ на внутренний',
      context: {
        section: '/services',
        object: { type: 'Service', id: api.id, environment: 'qa' },
      },
    });
    expect(await response.json()).toMatchObject({
      kind: 'proposal',
      proposal: {
        arguments: { id: target, fields: { environment: 'production' } },
      },
    });
  }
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
    {
      action: 'patch',
      type: 'Service',
      target: object.id,
      fields: { dependencies },
    },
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

test('creates in the explicitly named product and adds a relation with one revision', async () => {
  const actor = await testEditor(pool);
  const shop = await createEntity(pool, 'Product', { name: 'SHOP' }, actor);
  const other = await createEntity(pool, 'Service', { name: 'Other' }, actor);
  const db = await createEntity(
    pool,
    'DataResource',
    { name: 'SHOP PostgreSQL', kind: 'postgres' },
    actor,
  );
  const previous = await createEntity(
    pool,
    'DataResource',
    { name: 'Earlier', kind: 'redis' },
    actor,
  );
  async function instruction(
    text: string,
    candidate: unknown,
    target = other.id,
  ) {
    chatProvider({
      name: 'prepare_change',
      input: { candidate: JSON.stringify(candidate) },
    });
    const id = crypto.randomUUID();
    const response = await send({
      kind: 'message',
      id,
      text,
      context: {
        section: '/services',
        object: { type: 'Service', id: target },
      },
    });
    return { id, ...(await response.json()) };
  }
  const candidate = {
    action: 'create',
    type: 'Service',
    fields: { name: 'SHOP Reports', kind: 'worker', product_id: 'SHOP' },
  };
  const cmd = 'Создай в продукте SHOP сервис SHOP Reports типа worker';
  const made = await instruction(cmd, candidate);
  expect(made).toMatchObject({
    kind: 'proposal',
    proposal: {
      consequences: [
        {
          rows: [
            { field: 'Название', after: 'SHOP Reports' },
            { field: 'Вид', after: 'worker' },
            { field: 'Продукт', after: '«SHOP» (shop)' },
            { field: 'Slug', after: 'shop-reports' },
          ],
        },
      ],
    },
  });
  const saved = await (
    await send({ kind: 'execute', id: made.id, proposal: made.proposal })
  ).json();
  expect(saved).toMatchObject({
    kind: 'saved',
    links: [{ label: 'SHOP Reports', href: '/services/shop-reports' }],
  });
  expect(await (await send({ kind: 'status', id: made.id })).json()).toEqual(
    saved,
  );
  const id = saved.objects[0].id;
  const svc = await getEntity(pool, 'Service', id);
  expect(svc).toMatchObject({ product_id: shop.id, kind: 'worker' });
  expect((await instruction(cmd, candidate)).kind).toBe('clarification');
  await updateEntity(
    pool,
    'Service',
    id,
    {
      name: svc.name,
      slug: svc.slug,
      kind: 'worker',
      product_id: shop.id,
      expected_revision: svc.revision,
      data_resources: [
        { data_resource_id: previous.id, required: false, purpose: 'cache' },
      ],
    },
    actor,
  );
  const edit = await instruction(
    'Укажи описание «Отчёты о заказах» и добавь этому сервису обязательную связь с SHOP PostgreSQL',
    {
      action: 'patch',
      type: 'Service',
      target: 'current',
      fields: { description: 'Отчёты о заказах' },
      relation: {
        field: 'data_resources',
        target: 'SHOP PostgreSQL',
        required: true,
      },
    },
    id,
  );
  expect(edit).toMatchObject({
    kind: 'proposal',
    proposal: {
      consequences: [
        {
          rows: [
            {
              field: 'Описание',
              before: 'Не задано',
              after: 'Отчёты о заказах',
            },
            {
              field: 'Ресурсы данных',
              before: 'Нет связи',
              after: expect.stringContaining('Обязательная связь: Да'),
            },
          ],
        },
      ],
    },
  });
  await send({ kind: 'execute', id: edit.id, proposal: edit.proposal });
  expect(await getEntity(pool, 'Service', id)).toMatchObject({
    description: 'Отчёты о заказах',
    revision: 3,
    data_resources: expect.arrayContaining([
      expect.objectContaining({
        data_resource_id: previous.id,
        required: false,
        purpose: 'cache',
      }),
      expect.objectContaining({ data_resource_id: db.id, required: true }),
    ]),
  });
});

test('signed clarification accepts only the missing creation fields and requires confirmation', async () => {
  const candidate = { action: 'create', type: 'DataResource', fields: {} };
  chatProvider({
    name: 'prepare_change',
    input: { candidate: JSON.stringify(candidate) },
  });
  const id = crypto.randomUUID();
  const request = {
    kind: 'message' as const,
    id,
    text: 'Создай ресурс данных для отчётов',
    context: { section: '/data' as const },
  };
  const { draft } = await (await send(request)).json();
  expect(draft).toMatchObject({
    id,
    action: 'create',
    type: 'DataResource',
    missing: expect.arrayContaining(['name', 'kind']),
  });
  async function complete(d: typeof draft) {
    chatProvider({
      name: 'prepare_change',
      input: {
        candidate: JSON.stringify({
          ...candidate,
          fields: { name: 'Reports DB', kind: 'PostgreSQL' },
        }),
      },
    });
    return (
      await send({
        ...request,
        id: crypto.randomUUID(),
        text: 'Reports DB, PostgreSQL',
        draft: d,
      })
    ).json();
  }
  expect((await complete({ ...draft, expires: Date.now() - 1 })).kind).toBe(
    'clarification',
  );
  const { proposal } = await complete(draft);
  expect(proposal).toMatchObject({
    confirmation: true,
    arguments: { name: 'Reports DB', kind: 'postgres' },
  });
  expect((await pool.query('SELECT 1 FROM data_resources')).rowCount).toBe(0);
  await send({ kind: 'cancel', id: proposal.id, proposal });
  expect((await pool.query('SELECT 1 FROM data_resources')).rowCount).toBe(0);
  const again = (await complete(draft)).proposal;
  expect(
    await (
      await send({ kind: 'execute', id: again.id, proposal: again })
    ).json(),
  ).toMatchObject({ kind: 'saved' });
  expect((await pool.query('SELECT 1 FROM data_resources')).rowCount).toBe(1);
});

test.each([false, true])(
  'materializes exactly both named services and applies one transaction, create team=%s',
  async (mixed) => {
    const actor = await testEditor(pool);
    const product = await createEntity(
      pool,
      'Product',
      { name: 'SHOP' },
      actor,
    );
    const one = await createEntity(
      pool,
      'Service',
      { name: 'SHOP API', product_id: product.id },
      actor,
    );
    const two = await createEntity(
      pool,
      'Service',
      { name: 'SHOP Reports', product_id: product.id },
      actor,
    );
    const other = await createEntity(pool, 'Service', { name: 'Other' }, actor);
    const team = mixed ? 'Отчётность' : 'сопровождения';
    if (!mixed) await createEntity(pool, 'Team', { name: team }, actor);
    const candidate = {
      action: 'assign_owner',
      team,
      ...(mixed
        ? { createTeam: true, services: [two.name, one.name] }
        : { product: product.name }),
    };
    const text = mixed
      ? 'Создай команду “Отчётность” и назначь её владельцем SHOP Reports и SHOP API'
      : 'Назначь команду сопровождения всем сервисам продукта SHOP';
    chatProvider({
      name: 'prepare_change',
      input: { candidate: JSON.stringify(candidate) },
    });
    const id = crypto.randomUUID();
    const { proposal } = await (
      await send({
        kind: 'message',
        id,
        text,
        context: { section: '/services' },
      })
    ).json();
    expect(proposal).toMatchObject({
      confirmation: true,
      operation: 'apply_changes',
    });
    expect(proposal.arguments.objects).toHaveLength(mixed ? 3 : 2);
    for (const service of [one, two])
      expect(proposal.consequences).toContainEqual(
        expect.objectContaining({
          title: expect.stringContaining(service.slug),
        }),
      );
    expect((await getEntity(pool, 'Service', one.id)).revision).toBe(1);
    const vote = { kind: 'execute' as const, id, proposal };
    const result = await (await send(vote)).json();
    expect(result.kind).toBe('saved');
    expect(await (await send(vote)).json()).toEqual(result);
    expect(await (await send({ kind: 'status', id })).json()).toEqual(result);
    expect(
      (
        await pool.query(
          "SELECT 1 FROM audit_events WHERE origin='chat' AND transaction_id=$1",
          [result.transaction_id],
        )
      ).rowCount,
    ).toBe(mixed ? 3 : 2);
    expect(await getEntity(pool, 'Service', other.id)).toMatchObject({
      revision: 1,
      owner_team_id: null,
    });
  },
);

test('a new incoming edge invalidates archive preparation without changing the target', async () => {
  const actor = await testEditor(pool);
  const svc = await createEntity(pool, 'Service', { name: 'Архив' }, actor);
  const id = crypto.randomUUID();
  const proposal = await propose(
    'Убери текущий объект в архив',
    id,
    { action: 'archive', type: 'Service', target: 'current' },
    svc,
  );
  await createEntity(
    pool,
    'Service',
    { name: 'Новый клиент', dependencies: [{ depends_on_service_id: svc.id }] },
    actor,
  );
  expect(
    await (await send({ kind: 'execute', proposal, id })).json(),
  ).toMatchObject({
    kind: 'proposal',
    proposal: { consequences: expect.stringContaining('Новый клиент') },
  });
  expect(await getEntity(pool, 'Service', svc.id)).toMatchObject({
    revision: 1,
    archived_at: null,
  });
  expect(
    (await pool.query("SELECT 1 FROM audit_events WHERE origin='chat'"))
      .rowCount,
  ).toBe(0);
});

test('group selection refuses an empty or oversized set and requests a fresh review after membership changes', async () => {
  const actor = await testEditor(pool);
  const product = await createEntity(pool, 'Product', { name: 'SHOP' }, actor);
  await createEntity(pool, 'Team', { name: 'Platform' }, actor);
  const cmd = 'Назначь команду Platform всем сервисам продукта SHOP';
  async function prepareGroup() {
    chatProvider({
      name: 'prepare_change',
      input: {
        candidate: JSON.stringify({
          action: 'assign_owner',
          team: 'Platform',
          product: 'SHOP',
        }),
      },
    });
    return (
      await send({
        kind: 'message',
        id: crypto.randomUUID(),
        text: cmd,
        context: { section: '/services' },
      })
    ).json();
  }
  expect((await prepareGroup()).kind).toBe('clarification');
  await createEntity(
    pool,
    'Service',
    { name: 'First', product_id: product.id },
    actor,
  );
  const { proposal } = await prepareGroup();
  await createEntity(
    pool,
    'Service',
    { name: 'Second', product_id: product.id },
    actor,
  );
  const fresh = await (
    await send({ kind: 'execute', proposal, id: proposal.id })
  ).json();
  expect(fresh).toMatchObject({
    kind: 'proposal',
    proposal: { confirmation: true },
  });
  expect(fresh.proposal.arguments.objects).toHaveLength(2);
  expect(fresh.proposal.id).not.toBe(proposal.id);
  await send({
    kind: 'cancel',
    id: fresh.proposal.id,
    proposal: fresh.proposal,
  });
  const revoked = (await prepareGroup()).proposal;
  await revokeSession(pool, token);
  expect(
    (await send({ kind: 'execute', id: revoked.id, proposal: revoked })).status,
  ).toBe(401);
  ({ token } = await loginAs(pool));
  await pool.query(
    "INSERT INTO services(name,slug,product_id) SELECT 'Unit '||n,'unit-'||n,$1 FROM generate_series(1,199) n",
    [product.id],
  );
  expect((await prepareGroup()).kind).toBe('clarification');
  expect(
    (await pool.query("SELECT 1 FROM audit_events WHERE origin='chat'"))
      .rowCount,
  ).toBe(0);
});

test('a failed final assignment rolls back the new team, both owners and chat audit', async () => {
  const actor = await testEditor(pool);
  const one = await createEntity(pool, 'Service', { name: 'Alpha' }, actor);
  const two = await createEntity(pool, 'Service', { name: 'Beta' }, actor);
  chatProvider({
    name: 'prepare_change',
    input: {
      candidate: JSON.stringify({
        action: 'assign_owner',
        team: 'Новая',
        createTeam: true,
        services: [one.name, two.name],
      }),
    },
  });
  const id = crypto.randomUUID();
  const { proposal } = await (
    await send({
      id,
      kind: 'message',
      text: 'Создай команду «Новая» и назначь её владельцем Alpha и Beta',
      context: { section: '/services' },
    })
  ).json();
  expect(proposal).toBeDefined();
  await pool.query(
    `ALTER TABLE services ADD CONSTRAINT chat_test_owner_rejected CHECK (slug <> 'beta' OR owner_team_id IS NULL)`,
  );
  try {
    expect(
      (await (await send({ id, kind: 'execute', proposal })).json()).kind,
    ).not.toBe('saved');
    expect((await pool.query('SELECT 1 FROM teams')).rowCount).toBe(0);
    expect(
      (
        await pool.query(
          'SELECT 1 FROM services WHERE owner_team_id IS NOT NULL OR revision<>1',
        )
      ).rowCount,
    ).toBe(0);
    expect(
      (await pool.query("SELECT 1 FROM audit_events WHERE origin='chat'"))
        .rowCount,
    ).toBe(0);
  } finally {
    await pool.query(
      'ALTER TABLE services DROP CONSTRAINT chat_test_owner_rejected',
    );
  }
});

test('concurrent creation proposals keep one object and one audit event', async () => {
  async function createProposal() {
    chatProvider({
      name: 'prepare_change',
      input: {
        candidate: JSON.stringify({
          action: 'create',
          type: 'Service',
          fields: { name: 'Race' },
        }),
      },
    });
    const id = crypto.randomUUID();
    const { proposal } = await (
      await send({
        kind: 'message',
        id,
        text: 'Создай сервис Race',
        context: { section: '/services' },
      })
    ).json();
    return { kind: 'execute' as const, proposal, id };
  }
  const first = await createProposal(),
    second = await createProposal();
  const responses = await Promise.all([send(first), send(second)]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(
    (await pool.query("SELECT 1 FROM services WHERE name='Race'")).rowCount,
  ).toBe(1);
  expect(
    (await pool.query("SELECT 1 FROM audit_events WHERE origin='chat'"))
      .rowCount,
  ).toBe(1);
});

test('loss of access on a later membership page never signs a partial batch', async () => {
  const actor = await testEditor(pool);
  const product = await createEntity(pool, 'Product', { name: 'SHOP' }, actor);
  await createEntity(pool, 'Team', { name: 'Platform' }, actor);
  await pool.query(
    "INSERT INTO services(name,slug,product_id) SELECT 'Unit '||n,'unit-'||n,$1 FROM generate_series(1,51) n",
    [product.id],
  );
  const { prepareStructuredChange } = await import('@/server/chat/changes');
  const { executeCatalogOperation } = await import(
    '@/server/domain/catalog-operations'
  );
  const sign = vi.fn();
  const seen: string[] = [];
  await expect(
    prepareStructuredChange(
      token,
      {
        kind: 'message',
        id: crypto.randomUUID(),
        session: sessionMarker(token),
        history: [],
        context: { section: '/services' },
        text: 'Назначь команду Platform всем сервисам продукта SHOP',
      },
      { action: 'assign_owner', team: 'Platform', product: 'SHOP' },
      async (op, input) => {
        const result = await executeCatalogOperation(pool, op, input, () =>
          readSession(pool, token),
        );
        seen.push(op.name);
        if (op.name === 'list_services') await revokeSession(pool, token);
        return result;
      },
      sign,
    ),
  ).rejects.toMatchObject({ status: 401 });
  expect(seen.filter((op) => op === 'list_services')).toHaveLength(1);
  expect(sign).not.toHaveBeenCalled();
  expect(seen).not.toContain('plan_changes');
  expect(
    (await pool.query("SELECT 1 FROM audit_events WHERE origin='chat'"))
      .rowCount,
  ).toBe(0);
});

test('ordinary group instructions can update a scalar on an explicit list of another type', async () => {
  const actor = await testEditor(pool);
  const teams = [];
  for (const name of ['Alpha', 'Beta', 'Other'])
    teams.push(await createEntity(pool, 'Team', { name }, actor));
  const candidate = {
    action: 'batch_patch',
    type: 'Team',
    targets: ['Alpha', 'Beta'],
    fields: { description: 'Поддержка' },
  };
  chatProvider({
    name: 'prepare_change',
    input: { candidate: JSON.stringify(candidate) },
  });
  const id = crypto.randomUUID();
  const { proposal } = await (
    await send({
      kind: 'message',
      id,
      text: 'Укажи описание «Поддержка» у команд Alpha и Beta',
      context: { section: '/teams' },
    })
  ).json();
  expect(proposal).toMatchObject({
    confirmation: true,
    operation: 'apply_changes',
  });
  const result = await (await send({ kind: 'execute', proposal, id })).json();
  expect(result.kind).toBe('saved');
  expect(result.objects).toHaveLength(2);
  for (const [index, team] of teams.entries())
    expect((await getEntity(pool, 'Team', team.id)).description).toBe(
      index < 2 ? 'Поддержка' : null,
    );
});
