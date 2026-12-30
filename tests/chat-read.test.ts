import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  type ChatContext,
  chatResponse,
  chatStreamFrame,
  chatStreamType,
} from '@/chat/contract';
import { revokeSession, sessionMarker, tokenHash } from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  createEntity,
  operateEntity,
  previewArchive,
  updateEntity,
} from '@/server/domain/catalog';
import { loginAs, setTestCookie } from './auth-fixtures';
import { clearCatalog, testEditor } from './catalog-fixtures';

import { chatProvider } from './chat-provider';

const pool = createPool('TEST_DATABASE_URL');
const origin = 'https://atlas.test';
const secret = 'ATLAS_TEST_PRIVATE_CLIENT_VALUE';
let token: string;

beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', process.env.TEST_DATABASE_URL);
  vi.stubEnv('ATLAS_ORIGIN', origin);
  vi.stubEnv('ATLAS_CHAT_BASE_URL', 'https://model.test/v1');
  vi.stubEnv('ATLAS_CHAT_MODEL', 'compatible-model');
  vi.stubEnv('ATLAS_CHAT_PROXY_URL', undefined);
  vi.stubEnv('OIDC_CLIENT_SECRET', secret);
  await applyMigrations(pool);
  await clearCatalog(pool);
  ({ token } = await loginAs(pool, 'reader'));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  setTestCookie();
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
});

async function send(
  body: unknown,
  headers: Record<string, string> = {
    Origin: origin,
    'Content-Type': 'application/json',
  },
) {
  const { POST } = await import('@/app/api/chat/route');
  return POST(
    new Request(`${origin}/api/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  );
}
function question(
  context: ChatContext = { section: '/services' },
  text = 'Какая команда за него отвечает?',
) {
  return {
    kind: 'message',
    id: crypto.randomUUID(),
    session: sessionMarker(token),
    context,
    text,
  };
}

test('validates origin, content type, size and session before contacting the model', async () => {
  const fetch = chatProvider();
  for (const [body, headers, status] of [
    [
      question(),
      { Origin: 'https://elsewhere.test', 'Content-Type': 'application/json' },
      403,
    ],
    [question(), { Origin: origin, 'Content-Type': 'text/plain' }, 415],
    [{ ...question(), text: 'a'.repeat(70_000) }, undefined, 413],
    [{ ...question(), session: 'a'.repeat(43) }, undefined, 401],
    [{ ...question(), actor_user_id: crypto.randomUUID() }, undefined, 400],
  ] as const) {
    const response = await send(body, headers);
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  }
  expect(fetch).not.toHaveBeenCalled();
});

function withCards(text: string, ...object_ids: string[]) {
  return { name: 'answer_with_cards', input: { text, object_ids } };
}

test('chat search only offers cards from the requested archive mode', async () => {
  const actor = await testEditor(pool);
  const current = await createEntity(pool, 'Host', { name: 'Демо 1' }, actor);
  const old = await createEntity(pool, 'Host', { name: 'Демо 2' }, actor);
  await operateEntity(
    pool,
    'Host',
    old.id,
    'archive',
    {
      plan_id: (await previewArchive(pool, 'Host', old.id)).plan_id,
      expected_revision: 1,
    },
    actor,
  );
  for (const [text, archive, expected] of [
    ['Найди Демо', undefined, [current]],
    ['Найди Демо в архиве', 'archived', [old]],
    ['Найди все Демо, включая архив', 'all', [current, old]],
  ] as const) {
    chatProvider(
      { name: 'search_catalog', input: { q: 'Демо', archive } },
      withCards('Результаты', current.id, old.id),
    );
    const response = await send(question({ section: '/hosts' }, text));
    expect((await response.json()).links).toEqual(
      expected.map((host) => ({
        label: host.name,
        href: '/hosts/' + host.slug,
      })),
    );
  }
});

test('Карточки из поиска и по внешнему ключу открывают найденную конфигурацию', async () => {
  const actor = await testEditor(pool);
  await createEntity(pool, 'Environment', { name: 'QA', slug: 'qa' }, actor);
  const api = await createEntity(pool, 'Service', { name: 'Audit' }, actor);
  const key = 'qa:audit';
  await updateEntity(
    pool,
    'Service',
    api.id,
    {
      name: api.name,
      slug: api.slug,
      expected_revision: 1,
      environment: 'qa',
      external_keys: [{ key, environment: 'qa' }],
    },
    actor,
  );
  for (const tool of [
    { name: 'search_catalog', input: { q: key } },
    {
      name: 'read_catalog',
      input: {
        operation: 'find_objects_by_external_keys',
        arguments: JSON.stringify({ keys: [key] }),
      },
    },
    {
      name: 'read_catalog',
      input: {
        operation: 'get_service',
        arguments: JSON.stringify({ id: api.id, environment: 'qa' }),
      },
    },
  ]) {
    chatProvider(tool, withCards('Нашёл', api.id));
    const response = chatResponse.parse(
      await (
        await send(
          question({ section: '/services' }, 'Найди сервис по ключу qa:audit'),
        )
      ).json(),
    );
    expect(response).toMatchObject({
      links: [{ href: '/services/audit?env=qa' }],
    });
    for (const href of [
      '/services/audit?env=qa&next=evil',
      '/teams/audit?env=qa',
      '/services/audit?env=../qa',
    ]) {
      expect(
        chatResponse.safeParse({
          ...response,
          links: [{ label: 'Audit', href }],
        }).success,
      ).toBe(false);
    }
  }
});

test('a count skips cards, and search shows only explicitly selected verified cards', async () => {
  const actor = await testEditor(pool);
  await createEntity(
    pool,
    'Host',
    { name: 'Демо 001', kind: 'bare-metal' },
    actor,
  );
  const second = await createEntity(
    pool,
    'Host',
    { name: 'Демо 002', kind: 'bare-metal' },
    actor,
  );
  chatProvider(
    {
      name: 'read_catalog',
      input: {
        operation: 'list_hosts',
        arguments: JSON.stringify({ kind: 'bare-metal', page_size: 1 }),
      },
    },
    'Два физических сервера',
    { name: 'search_catalog', input: { q: 'Демо', object_type: 'Host' } },
    withCards('Вот Демо 002', second.id, crypto.randomUUID(), second.id),
  );
  expect(
    await (
      await send(
        question({ section: '/hosts' }, 'Сколько физических серверов?'),
      )
    ).json(),
  ).toEqual({
    kind: 'answer',
    text: 'Два физических сервера',
    links: [],
  });
  expect(
    await (
      await send(question({ section: '/hosts' }, 'Найди Демо 002'))
    ).json(),
  ).toEqual({
    kind: 'answer',
    text: 'Вот Демо 002',
    links: [{ label: second.name, href: `/hosts/${second.slug}` }],
  });
});

test.each([true, false, null])(
  'reads the consumer and required=%s from its incoming edge',
  async (required) => {
    const actor = await testEditor(pool);
    const db = await createEntity(
      pool,
      'DataResource',
      { name: 'SHOP PostgreSQL', kind: 'postgres' },
      actor,
    );
    const service = await createEntity(
      pool,
      'Service',
      {
        name: 'SHOP API',
        data_resources: [{ data_resource_id: db.id, required }],
      },
      actor,
    );
    const search = { name: 'search_catalog', input: { q: 'PostgreSQL' } };
    const relations = {
      name: 'read_catalog',
      input: {
        operation: 'get_object_relations',
        arguments: JSON.stringify({ object_type: 'DataResource', id: db.id }),
      },
    };
    const provider = chatProvider(
      search,
      relations,
      withCards('SHOP API', service.id),
      search,
      relations,
      String(required),
    );
    const first = question(
      { section: '/data' },
      'Какие сервисы используют PostgreSQL?',
    );
    const answer = chatResponse.parse(await (await send(first)).json());
    expect(answer).toMatchObject({
      kind: 'answer',
      links: expect.arrayContaining([
        { label: service.name, href: '/services/shop-api' },
      ]),
    });
    const second = {
      ...question({ section: '/data' }, 'Связь обязательная?'),
      history: [
        { role: 'user', text: first.text },
        { role: 'assistant', text: service.name },
      ],
    };
    expect(await (await send(second)).json()).toMatchObject({
      kind: 'answer',
      text: String(required),
    });
    for (const i of [2, 5]) {
      const messages = JSON.parse(
        String(provider.mock.calls[i][1].body),
      ).messages;
      expect(JSON.parse(messages.at(-1).content)).toMatchObject({
        incoming: [
          expect.objectContaining({
            source_id: service.id,
            target_id: db.id,
            required,
          }),
        ],
      });
    }
  },
);

test('greets from the captured card without reading and suppresses invented links and secrets', async () => {
  const context = {
    section: '/services',
    object: { id: crypto.randomUUID(), type: 'Service', tab: 'history' },
  } as const;
  const provider = chatProvider('Привет, ' + secret);
  const result = await (await send(question(context, 'Привет'))).json();
  expect(result).toEqual({
    kind: 'answer',
    text: 'Привет, [скрыто]',
    links: [],
  });
  expect(
    JSON.parse(
      JSON.parse(String(provider.mock.calls[0][1].body)).messages.at(-1)
        .content,
    ).page,
  ).toEqual(context);
});

test('Redis and PostgreSQL use the same tools and preserve both consumer attributes', async () => {
  const actor = await testEditor(pool);
  const redis = await createEntity(
    pool,
    'DataResource',
    { name: 'Общий Redis', kind: 'redis' },
    actor,
  );
  const services = [];
  for (const [name, required] of [
    ['SHOP API', false],
    ['SHOP worker', true],
  ] as const)
    services.push(
      await createEntity(
        pool,
        'Service',
        { name, data_resources: [{ data_resource_id: redis.id, required }] },
        actor,
      ),
    );
  const provider = chatProvider(
    { name: 'search_catalog', input: { q: 'Redis' } },
    {
      name: 'read_catalog',
      input: {
        operation: 'get_object_relations',
        arguments: JSON.stringify({
          object_type: 'DataResource',
          id: redis.id,
        }),
      },
    },
    withCards(
      'SHOP worker и SHOP API',
      ...services.map((service) => service.id),
    ),
  );
  expect(
    await (
      await send(question({ section: '/data' }, 'Кто использует Redis?'))
    ).json(),
  ).toMatchObject({
    kind: 'answer',
    links: expect.arrayContaining([
      { label: 'SHOP worker', href: '/services/shop-worker' },
      { label: 'SHOP API', href: '/services/shop-api' },
    ]),
  });
  const body = JSON.parse(String(provider.mock.calls[2][1].body));
  expect(JSON.parse(body.messages.at(-1).content).incoming).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ source_name: 'SHOP API', required: false }),
      expect.objectContaining({ source_name: 'SHOP worker', required: true }),
    ]),
  );
  expect(body.tools).toEqual(
    JSON.parse(String(provider.mock.calls[0][1].body)).tools,
  );
});

test('ambiguous candidates carry fresh slugs and a second question reads the selected object', async () => {
  const actor = await testEditor(pool);
  const databases = [];
  const clients = [];
  for (const slug of ['db-one', 'db-two']) {
    const db = await createEntity(
      pool,
      'DataResource',
      { name: 'База', kind: 'postgres', slug },
      actor,
    );
    databases.push(db);
    clients.push(
      await createEntity(
        pool,
        'Service',
        {
          name: `Client ${slug}`,
          data_resources: [{ data_resource_id: db.id }],
        },
        actor,
      ),
    );
  }
  const provider = chatProvider(
    { name: 'search_catalog', input: { q: 'База', exact: true } },
    {
      name: 'clarify',
      input: {
        question: 'db-one или db-two?',
        object_ids: databases.map((db) => db.id),
      },
    },
    { name: 'search_catalog', input: { q: 'db-two', exact: true } },
    {
      name: 'read_catalog',
      input: {
        operation: 'get_object_relations',
        arguments: JSON.stringify({
          object_type: 'DataResource',
          id: databases[1].id,
        }),
      },
    },
    withCards('Client db-two', clients[1].id),
  );
  const first = await (
    await send(question({ section: '/data' }, 'Найди Базу'))
  ).json();
  expect(first).toMatchObject({
    kind: 'clarification',
    links: expect.arrayContaining([
      { label: 'База (db-two)', href: '/data/db-two' },
    ]),
  });
  const second = await (
    await send({
      ...question({ section: '/data' }, 'db-two'),
      history: [{ role: 'assistant', text: first.text }],
    })
  ).json();
  expect(second.links).toContainEqual({
    label: 'Client db-two',
    href: '/services/client-db-two',
  });
  expect(JSON.stringify(second.links)).not.toContain('db-one');
  expect(
    JSON.parse(
      JSON.parse(String(provider.mock.calls[3][1].body)).messages.at(-1)
        .content,
    ).items,
  ).toHaveLength(1);
});

test.each([true, false])(
  'enforces the whole-step gate and accepts text on step twelve: %s',
  async (finish) => {
    vi.stubEnv('APP_ENV', 'development');
    vi.stubEnv('ATLAS_CHAT_DEBUG', '1');
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const call = { name: 'search_catalog', input: { q: 'ARG_MARKER' } };
    const provider = chatProvider(
      [call, call],
      ...Array.from({ length: 10 }, () => call),
      finish ? 'Завершено' : call,
    );
    const response = await (
      await send(question({ section: '/data' }, 'QUESTION_MARKER'))
    ).json();
    expect(response.kind).toBe(finish ? 'answer' : 'read_error');
    expect(provider).toHaveBeenCalledTimes(12);
    const trace = JSON.parse(log.mock.calls.at(-1)?.[1]);
    expect(trace.reason).toBe(finish ? 'answer' : 'step_limit');
    expect(trace.operations).toHaveLength(finish ? 10 : 11);
    expect(JSON.stringify(trace)).not.toMatch(/ARG_MARKER|QUESTION_MARKER/);
  },
);

test.each([true, false])(
  'revocation between provider steps suppresses protected output (stream=%s)',
  async (stream) => {
    const provider = chatProvider(
      { name: 'search_catalog', input: { q: 'SHOP' } },
      'Защищённый результат',
    );
    const original = provider.getMockImplementation();
    if (!original) throw new Error('FIXTURE');
    provider
      .mockImplementationOnce(original)
      .mockImplementationOnce(async (url, init) => {
        await revokeSession(pool, token);
        return original(url, init);
      });
    const response = await send(question(), {
      Origin: origin,
      'Content-Type': 'application/json',
      Accept: stream ? chatStreamType : 'application/json',
    });
    if (stream)
      expect(chatStreamFrame.parse(JSON.parse(await response.text()))).toEqual({
        kind: 'expired',
      });
    else expect(response.status).toBe(401);
  },
);

test('an expired rights window in a streamed response keeps the session recoverable', async () => {
  const provider = chatProvider('Результат с истёкшими правами');
  const original = provider.getMockImplementation();
  if (!original) throw new Error('FIXTURE');
  provider.mockImplementationOnce(async (url, init) => {
    await pool.query(
      "UPDATE atlas_sessions SET rights_valid_until=clock_timestamp()-interval '1 second' WHERE token_hash=$1",
      [tokenHash(token)],
    );
    return original(url, init);
  });
  const response = await send(question(), {
    Origin: origin,
    'Content-Type': 'application/json',
    Accept: chatStreamType,
  });
  const frame = chatStreamFrame.parse(JSON.parse(await response.text()));
  expect(frame).toMatchObject({
    kind: 'result',
    result: { kind: 'refresh_required' },
  });
});

test('uses the stateless Responses provider with tools', async () => {
  vi.stubEnv('ATLAS_CHAT_BASE_URL', 'https://api.openai.com/v1');
  vi.stubEnv('ATLAS_CHAT_MODEL', 'gpt-6.1-terra');
  vi.stubEnv('ATLAS_CHAT_API_KEY', 'synthetic-test');
  const fetch = vi.fn(async (_url: unknown, _init: RequestInit) =>
    Response.json({
      id: 'resp_test',
      model: 'gpt-6.1-terra',
      output: [
        {
          type: 'message',
          id: 'msg_1',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: 'Привет', annotations: [] }],
        },
      ],
      usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
    }),
  );
  vi.stubGlobal('fetch', fetch);
  expect(await (await send(question())).json()).toMatchObject({
    kind: 'answer',
    text: 'Привет',
  });
  expect(String(fetch.mock.calls[0][0])).toBe(
    'https://api.openai.com/v1/responses',
  );
  expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toMatchObject({
    store: false,
    reasoning: { effort: 'none' },
  });
});

test('only model requests use the configured proxy', async () => {
  const requests: string[] = [];
  await using proxy = createServer((request, response) => {
    requests.push(request.url ?? '');
    response.setHeader('content-type', 'application/json');
    response.end(
      JSON.stringify({
        id: 'fixture',
        created: 1,
        model: 'compatible-model',
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: { role: 'assistant', content: 'Привет' },
          },
        ],
      }),
    );
  });
  proxy.on('connect', (request, socket) => {
    requests.push(request.url ?? '');
    socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
  });
  await once(proxy.listen(0, '127.0.0.1'), 'listening');
  const address = proxy.address();
  if (!address || typeof address === 'string') throw new Error('PROXY_ADDRESS');
  const proxyURL = `http://127.0.0.1:${address.port}`;

  vi.stubEnv('ATLAS_CHAT_PROXY_URL', proxyURL);
  vi.stubEnv('ATLAS_CHAT_BASE_URL', 'http://model.test/v1');
  expect(await (await send(question())).json()).toMatchObject({
    kind: 'answer',
    text: 'Привет',
  });
  await (await fetch(`${proxyURL}/health`)).text();

  vi.stubEnv('ATLAS_CHAT_BASE_URL', 'https://model.test/v1');
  expect(await (await send(question())).json()).toMatchObject({
    kind: 'model_unavailable',
  });
  expect(requests).toEqual([
    'http://model.test/v1/chat/completions',
    '/health',
    'model.test:443',
  ]);
});

test('distinguishes empty search, zero incoming edges and failed second read', async () => {
  const actor = await testEditor(pool);
  const db = await createEntity(
    pool,
    'DataResource',
    { name: 'Isolated', kind: 'postgres' },
    actor,
  );
  const read = (id: string) => ({
    name: 'read_catalog',
    input: {
      operation: 'get_object_relations',
      arguments: JSON.stringify({ object_type: 'DataResource', id }),
    },
  });
  const search = (q: string) => ({ name: 'search_catalog', input: { q } });
  const provider = chatProvider(
    search('Missing'),
    'Совпадений нет',
    read(db.id),
    'Входящих связей нет',
    search('Isolated'),
    read(crypto.randomUUID()),
  );
  for (const expected of ['Совпадений нет', 'Входящих связей нет']) {
    expect(await (await send(question())).json()).toMatchObject({
      kind: 'answer',
      text: expected,
    });
  }
  expect(await (await send(question())).json()).toMatchObject({
    kind: 'read_error',
    text: expect.stringContaining('Isolated'),
  });
  expect(provider).toHaveBeenCalledTimes(6);
});

test.each(['deadline', 'cancel'] as const)(
  'discards a late provider result on %s',
  async (reason) => {
    const controller = new AbortController();
    const deadline = new AbortController();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
      ms === 60000 ? deadline.signal : timeout(ms),
    );
    vi.stubEnv('APP_ENV', 'development');
    vi.stubEnv('ATLAS_CHAT_DEBUG', '1');
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const provider = chatProvider({
      name: 'search_catalog',
      input: { q: 'Private marker' },
    });
    const original = provider.getMockImplementation();
    if (!original) throw new Error('FIXTURE');
    provider.mockImplementationOnce(async (url, init) => {
      (reason === 'deadline' ? deadline : controller).abort();
      return original(url, init);
    });
    const { answerChatMessage } = await import('@/server/chat/message');
    const { chatRequest } = await import('@/chat/contract');
    const msg = chatRequest.parse(question());
    if (msg.kind !== 'message') throw new Error('FIXTURE');
    const run = answerChatMessage(pool, token, msg, controller.signal);
    if (reason === 'cancel') await expect(run).rejects.toThrow();
    else
      expect(await run).toMatchObject({
        kind: 'read_error',
        text: expect.stringContaining('время'),
      });
    expect(JSON.parse(log.mock.calls.at(-1)?.[1])).toMatchObject({
      operations: [],
      reason: reason === 'cancel' ? 'cancelled' : 'deadline',
    });
  },
);

test('passes filtered totals, inherited ownership and the domain impact result to the next step', async () => {
  const actor = await testEditor(pool);
  const team = await createEntity(pool, 'Team', { name: 'Владельцы' }, actor);
  const product = await createEntity(
    pool,
    'Product',
    { name: 'Каталог', owner_team_id: team.id },
    actor,
  );
  const first = await createEntity(
    pool,
    'Service',
    { name: 'Первый', product_id: product.id },
    actor,
  );
  await createEntity(
    pool,
    'Service',
    {
      name: 'Второй',
      product_id: product.id,
      dependencies: [{ depends_on_service_id: first.id, required: false }],
    },
    actor,
  );
  const read = (operation: string, args: unknown) => ({
    name: 'read_catalog',
    input: { operation, arguments: JSON.stringify(args) },
  });
  const provider = chatProvider(
    read('list_services', { page_size: 1, product_id: product.id }),
    read('get_object_relations', { object_type: 'Service', id: first.id }),
    read('get_service_impact', { object_type: 'Service', id: first.id }),
    'Готово',
  );
  expect(
    await (
      await send(
        question(
          { section: '/services', object: { type: 'Service', id: first.id } },
          'Сколько сервисов у продукта, кто отвечает за этот сервис и кого затронет его отказ?',
        ),
      )
    ).json(),
  ).toMatchObject({ kind: 'answer' });
  const facts = (n: number) =>
    JSON.parse(
      JSON.parse(String(provider.mock.calls[n][1].body)).messages.at(-1)
        .content,
    );
  expect(facts(1)).toMatchObject({
    total: 2,
    returned: 1,
    incomplete: true,
    query: { product_id: product.id },
  });
  expect(facts(2).responsibility).toMatchObject({
    owner: { id: team.id },
    inherited_from: { id: product.id },
  });
  const { getServiceImpact } = await import('@/server/domain/service-impact');
  expect(facts(3)).toEqual(await getServiceImpact(pool, first.id));
});

test('records one sanitized completion on greeting, provider failure and failed read', async () => {
  vi.stubEnv('APP_ENV', 'development');
  vi.stubEnv('ATLAS_CHAT_DEBUG', '1');
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  for (const [steps, reason] of [
    [['Привет'], 'answer'],
    [[], 'model_unavailable'],
    [
      [
        {
          name: 'read_catalog',
          input: {
            operation: 'get_team',
            arguments: JSON.stringify({ id: crypto.randomUUID() }),
          },
        },
      ],
      'read_error',
    ],
  ] as const) {
    chatProvider(...steps);
    await send(question({ section: '/teams' }, 'QUESTION_MARKER'));
    const trace = JSON.parse(log.mock.calls.at(-1)?.[1]);
    expect(trace.reason).toBe(reason);
    expect(trace.operations.length).toBe(reason === 'read_error' ? 1 : 0);
    expect(JSON.stringify(trace)).not.toContain('QUESTION_MARKER');
  }
  expect(log).toHaveBeenCalledTimes(3);
});

test('captures the submitted card even if the browser changes location while a step is pending', async () => {
  const actor = await testEditor(pool);
  const first = await createEntity(pool, 'Service', { name: 'Alpha' }, actor);
  const second = await createEntity(pool, 'Service', { name: 'Beta' }, actor);
  const context: ChatContext = {
    section: '/services',
    object: { type: 'Service', id: first.id, tab: 'relations' },
  };
  const provider = chatProvider(
    {
      name: 'read_catalog',
      input: {
        operation: 'get_service',
        arguments: JSON.stringify({ id: first.id }),
      },
    },
    withCards('Alpha', first.id),
  );
  const original = provider.getMockImplementation();
  if (!original) throw new Error('FIXTURE');
  const entered = Promise.withResolvers<void>(),
    resume = Promise.withResolvers<void>();
  provider.mockImplementationOnce(async (url, init) => {
    entered.resolve();
    await resume.promise;
    return original(url, init);
  });
  const operation = send(question(context, 'Как называется этот сервис?'));
  await entered.promise;
  context.object = { type: 'Service', id: second.id };
  resume.resolve();
  expect(await (await operation).json()).toMatchObject({
    kind: 'answer',
    links: [{ label: 'Alpha', href: '/services/alpha' }],
  });
  const messages = JSON.parse(String(provider.mock.calls[1][1].body)).messages;
  expect(JSON.parse(messages.at(-1).content).id).toBe(first.id);
  expect(JSON.stringify(messages)).not.toContain(second.id);
});
