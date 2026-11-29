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
import { chatProvider } from './chat-provider';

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
  vi.unstubAllGlobals();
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
  const call = {
    name: 'prepare_change',
    input: {
      candidate: JSON.stringify({
        action: 'patch',
        type: 'Service',
        target: 'current',
        fields: { needs_attention: true },
      }),
    },
  };
  chatProvider(call);
  const prepared = await send(token, message);
  expect(prepared.status).toBe(200);
  const proposal = (await prepared.json()).proposal as ChatProposal;
  expect(proposal).toBeTruthy();
  const vote = { id, kind: 'execute', proposal };

  await pool.query(
    "UPDATE atlas_sessions SET access_level='reader' WHERE token_hash=$1",
    [tokenHash(token)],
  );
  chatProvider(call);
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

test.each(['Как создать сервис?', 'Не создай сервис', 'Поясни изменения'])(
  'even an unsolicited model proposal cannot write without confirmation: %s',
  async (text) => {
    const { token } = await loginAs(pool);
    chatProvider({
      name: 'prepare_change',
      input: {
        candidate: JSON.stringify({
          action: 'create',
          type: 'Service',
          fields: { name: 'Чужая цель' },
        }),
      },
    });
    const response = await send(token, {
      kind: 'message',
      id: crypto.randomUUID(),
      text,
      context: { section: '/services' },
      history: [{ role: 'user', text: 'Создай сервис Чужая цель' }],
    });
    expect(await response.json()).toMatchObject({
      kind: 'proposal',
      proposal: { confirmation: true },
    });
    expect((await pool.query('SELECT 1 FROM services')).rowCount).toBe(0);
  },
);

test.each(['json', 'ndjson'] as const)(
  'stops pending provider and database work at the common deadline in %s',
  async (format) => {
    const { token } = await loginAs(pool, 'reader');
    const deadline = new AbortController();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const timer = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((ms) =>
        ms === 60000 ? deadline.signal : timeout(ms),
      );
    try {
      const provider = chatProvider();
      const started = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      provider.mockImplementationOnce(async () => {
        started.resolve();
        await release.promise;
        throw new Error('Unreachable late result');
      });
      const operation = POST(
        new Request(origin + '/api/chat', {
          method: 'POST',
          headers: {
            origin,
            'Content-Type': 'application/json',
            accept:
              format === 'json' ? 'application/json' : 'application/x-ndjson',
          },
          body: JSON.stringify({
            kind: 'message',
            id: crypto.randomUUID(),
            session: sessionMarker(token),
            context: { section: '/data' },
            text: 'Найди объект',
          }),
        }),
      );
      await started.promise;
      deadline.abort();
      const response = await operation;
      const frame = JSON.parse((await response.text()).trim());
      release.resolve();
      expect(frame.result ?? frame).toMatchObject({
        kind: 'read_error',
        text: expect.stringContaining('время'),
      });
      expect(provider).toHaveBeenCalledTimes(1);
    } finally {
      timer.mockRestore();
    }
  },
);

test.each(['request', 'stream'] as const)(
  'aborts provider fetch when the %s is closed',
  async (source) => {
    const { token } = await loginAs(pool, 'reader');
    const disconnect = new AbortController();
    const started = Promise.withResolvers<AbortSignal>();
    const provider = chatProvider();
    provider.mockImplementationOnce(async (_url, init) => {
      const signal = init.signal;
      if (!signal) throw new Error('FIXTURE');
      started.resolve(signal);
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true }),
      );
      signal.throwIfAborted();
      return new Response();
    });
    const result = POST(
      new Request(origin + '/api/chat', {
        method: 'POST',
        signal: disconnect.signal,
        headers: {
          origin,
          'Content-Type': 'application/json',
          accept: 'application/x-ndjson',
        },
        body: JSON.stringify({
          kind: 'message',
          id: crypto.randomUUID(),
          session: sessionMarker(token),
          context: { section: '/data' },
          text: 'Привет',
        }),
      }),
    );
    const providerSignal = await started.promise;
    const response = await result;
    if (source === 'stream') await response.body?.cancel();
    else {
      disconnect.abort();
      expect(await response.text()).toBe('');
    }
    expect(providerSignal.aborted).toBe(true);
    expect(provider).toHaveBeenCalledTimes(1);
  },
);

test.each(['application/json', 'application/x-ndjson'])(
  'returns safe failures and limit outcomes in %s',
  async (accept) => {
    const { token } = await loginAs(pool, 'reader');
    vi.stubEnv('APP_ENV', 'development');
    vi.stubEnv('ATLAS_CHAT_DEBUG', '1');
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const call = { name: 'search_catalog', input: { q: 'PRIVATE_ARG' } };
      for (const [steps, expected, reason] of [
        [[], 'model_unavailable', 'model_unavailable'],
        [Array(12).fill(call), 'read_error', 'step_limit'],
      ] as const) {
        const provider = chatProvider(...steps);
        const response = await POST(
          new Request(origin + '/api/chat', {
            method: 'POST',
            headers: { origin, accept, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              kind: 'message',
              id: crypto.randomUUID(),
              session: sessionMarker(token),
              context: { section: '/data' },
              text: 'PRIVATE_QUESTION',
            }),
          }),
        );
        const frame = JSON.parse((await response.text()).trim());
        expect((frame.result ?? frame).kind).toBe(expected);
        expect(provider.mock.calls.length).toBe(steps.length || 1);
        expect(JSON.parse(log.mock.calls.at(-1)?.[1]).reason).toBe(reason);
        expect(JSON.stringify(log.mock.calls)).not.toMatch(
          /PRIVATE_ARG|PRIVATE_QUESTION/,
        );
      }
    } finally {
      log.mockRestore();
    }
  },
);
