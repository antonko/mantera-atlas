import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DELETE, GET, POST } from '@/app/api/mcp/route';
import { revokeMcpKey } from '@/app/settings/mcp/actions';
import { readSession } from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { issueMcpKey } from '@/server/domain/mcp-keys';
import { toolAccess } from '@/server/mcp/infrastructure';
import { loginAs, setTestCookie } from './auth-fixtures';
import { clearCatalog } from './catalog-fixtures';

const pool = createPool('TEST_DATABASE_URL');
const origin = 'https://atlas.test';
let log: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', process.env.TEST_DATABASE_URL);
  for (const [key, value] of Object.entries({
    ATLAS_ORIGIN: origin,
    OIDC_ISSUER: 'https://identity.test',
    OIDC_CLIENT_ID: 'atlas',
    OIDC_CLIENT_SECRET: 'CONTROL_CLIENT_SECRET',
    OIDC_SCOPES: 'openid profile offline_access',
    OIDC_GROUPS_CLAIM: 'groups',
    OIDC_READER_GROUP: 'readers',
    OIDC_EDITOR_GROUP: 'editors',
  }))
    vi.stubEnv(key, value);
  await applyMigrations(pool);
  await clearCatalog(pool);
  await pool.query('DELETE FROM atlas_mcp_keys');
  await pool.query('DELETE FROM atlas_mcp_grants');
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  setTestCookie();
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
});

async function credential(level: 'reader' | 'editor', subject: string = level) {
  const session = await loginAs(pool, level, {
    issuer: 'https://identity.test',
    subject,
    name: `Владелец ${subject}`,
  });
  const user = await readSession(pool, session.token);
  if (!user) throw new Error('TEST_USER_MISSING');
  await pool.query(
    `INSERT INTO atlas_mcp_grants(user_id,access_level,rights_valid_until,decision_seq)
    VALUES($1,$2,clock_timestamp()+interval '5 minutes',0)
    ON CONFLICT(user_id) DO UPDATE SET access_level=$2,rights_valid_until=excluded.rights_valid_until`,
    [user.id, level],
  );
  return { ...(await issueMcpKey(pool, user.id, null)), user, session };
}
async function request(
  token?: string,
  method = 'tools/list',
  params: unknown = {},
  extra: Record<string, string | undefined> = {},
) {
  return POST(
    new Request(`${origin}/api/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...Object.fromEntries(
          Object.entries(extra).filter(
            (entry): entry is [string, string] => entry[1] !== undefined,
          ),
        ),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
}
async function payload(response: Response) {
  const text = await response.text();
  return JSON.parse(
    text.includes('data:')
      ? (text
          .split('\n')
          .find((s) => s.startsWith('data: '))
          ?.slice(6) ?? '{}')
      : text,
  );
}
async function call(token: string, name: string, args: unknown = {}) {
  const response = await request(token, 'tools/call', {
    name,
    arguments: args,
  });
  const body = await payload(response);
  return body.result
    ? {
        ...body.result,
        data: (() => {
          try {
            return JSON.parse(body.result.content[0].text);
          } catch {
            return null;
          }
        })(),
      }
    : body;
}

test('Bearer is required, origin/host are checked, and a web cookie cannot authenticate MCP', async () => {
  const c = await credential('editor');
  for (const extra of [
    {},
    { cookie: `atlas_session=${c.session.token}` },
    { authorization: c.token },
    { authorization: `Basic ${c.token}` },
    { authorization: `Bearer atlas_mcp_${'x'.repeat(43)}` },
  ]) {
    const response = await request(undefined, 'tools/list', {}, extra);
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain('Bearer');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.text()).not.toContain(c.token);
  }
  expect(
    (await request(c.token, 'tools/list', {}, { origin: 'https://evil.test' }))
      .status,
  ).toBe(403);
  expect(
    (await request(c.token, 'tools/list', {}, { host: 'evil.test' })).status,
  ).toBe(403);
  await pool.query('DELETE FROM atlas_sessions WHERE user_id=$1', [c.user.id]);
  expect((await request(c.token)).status).toBe(200);
});

test('every registered tool has explicit access; reader cannot call any mutation', async () => {
  const c = await credential('reader');
  const tools = (await payload(await request(c.token))).result.tools;
  expect(tools.length).toBeGreaterThan(70);
  expect(new Set(tools.map((t: { name: string }) => t.name))).toEqual(
    new Set(Object.keys(toolAccess)),
  );
  for (const tool of tools) {
    if (toolAccess[tool.name] !== 'editor') continue;
    const id = crypto.randomUUID();
    const fields = {
      name: 'Запрещённая запись',
      ...(tool.name.endsWith('_hosting')
        ? { hosting_kind: 'owned', provider: 'test' }
        : {}),
      ...(tool.name.endsWith('_data_resource') ? { kind: 'postgres' } : {}),
    };
    if (tool.name.endsWith('_repository'))
      Object.assign(fields, { url: 'https://example.test/repo' });
    const args =
      tool.name === 'apply_changes'
        ? {
            objects: [{ object_type: 'Team', fields: { name: 'Запрещено' } }],
            plan_id: '0'.repeat(64),
          }
        : tool.name.startsWith('create_')
          ? fields
          : tool.name.startsWith('update_')
            ? { ...fields, id, expected_revision: 1 }
            : {
                id,
                expected_revision: 1,
                ...(tool.name.startsWith('revert_')
                  ? { target_revision: 1 }
                  : {}),
              };
    const result = await call(c.token, tool.name, args);
    expect(result.data, tool.name).toMatchObject({
      error: { code: 'FORBIDDEN' },
    });
  }
  expect(
    (await pool.query('SELECT count(*)::int n FROM audit_events')).rows[0].n,
  ).toBe(0);
  expect((await call(c.token, 'list_hostings')).data.total).toBe(0);
  const unknown = await call(c.token, 'not_a_tool');
  expect(unknown.isError ?? !!unknown.error).toBe(true);
});

test('editor writes as the key owner, preserves conflicts and atomically records MCP author', async () => {
  const a = await credential('editor', 'a');
  const b = await credential('editor', 'b');
  const created = await call(a.token, 'create_team', {
    name: 'CONTROL_CATALOG_VALUE',
  });
  expect(created.isError).not.toBe(true);
  const changed = await call(b.token, 'update_team', {
    id: created.data.id,
    name: 'Новое имя',
    expected_revision: 1,
  });
  expect(changed.isError).not.toBe(true);
  const failed = await call(a.token, 'update_team', {
    id: created.data.id,
    name: 'Старая версия',
    expected_revision: 1,
  });
  expect(failed.data.error.code).toBe('REVISION_CONFLICT');
  expect(
    (
      await pool.query(
        'SELECT origin,actor_kind,actor_user_id,actor_label FROM audit_events ORDER BY seq',
      )
    ).rows,
  ).toEqual([
    {
      origin: 'mcp',
      actor_kind: 'user',
      actor_user_id: a.user.id,
      actor_label: a.user.display_name,
    },
    {
      origin: 'mcp',
      actor_kind: 'user',
      actor_user_id: b.user.id,
      actor_label: b.user.display_name,
    },
  ]);
  const logs = log.mock.calls.map(([entry]: unknown[]) =>
    JSON.parse(String(entry)),
  );
  expect(
    logs.some(
      (entry: {
        event: string;
        user_id?: string;
        key_id?: string;
        operation?: string;
        outcome?: string;
      }) =>
        entry.event === 'MCP_REQUEST' &&
        entry.user_id === a.user.id &&
        entry.key_id === a.key.id,
    ),
  ).toBe(true);
  expect(
    logs.some(
      (entry: {
        event: string;
        user_id?: string;
        key_id?: string;
        operation?: string;
        outcome?: string;
      }) =>
        entry.event === 'MCP_TOOL' &&
        entry.operation === 'create_team' &&
        entry.outcome === 'success',
    ),
  ).toBe(true);
  expect(JSON.stringify(logs)).not.toMatch(
    /CONTROL_|atlas_mcp_|token_hash|arguments/,
  );
});

test('replacement/revoke are immediate and stale or foreign actions cannot revoke a new key', async () => {
  const a = await credential('reader', 'a');
  const b = await credential('reader', 'b');
  expect(await revokeMcpKey(a.key.id)).toMatchObject({
    ok: false,
    status: 409,
  });
  setTestCookie(a.session.token);
  const next = await issueMcpKey(pool, a.user.id, a.key.id);
  expect(await revokeMcpKey(a.key.id)).toMatchObject({
    ok: false,
    status: 409,
  });
  expect((await request(a.token)).status).toBe(401);
  expect((await request(next.token)).status).toBe(200);
  expect(await revokeMcpKey(next.key.id)).toMatchObject({ ok: true });
  expect((await request(next.token)).status).toBe(401);
  expect((await request(b.token)).status).toBe(200);
});

test('expired rights fail closed even with a valid key and fresh web session', async () => {
  const c = await credential('editor');
  await pool.query(
    "UPDATE atlas_mcp_grants SET rights_valid_until=clock_timestamp()-interval '1 second' WHERE user_id=$1",
    [c.user.id],
  );
  const response = await request(c.token);
  expect(response.status).toBe(403);
  expect(await response.text()).not.toContain(c.token);
});

test('stateless methods, bounded bodies and validation failures preserve safe request and tool logs', async () => {
  const c = await credential('editor');
  for (const handler of [GET, DELETE]) {
    const response = await handler(
      new Request(`${origin}/api/mcp`, {
        method: handler === GET ? 'GET' : 'DELETE',
        headers: { authorization: `Bearer ${c.token}` },
      }),
    );
    expect(response.status).toBe(405);
  }
  expect(
    (
      await POST(
        new Request(`${origin}/api/mcp?token=${c.token}`, { method: 'POST' }),
      )
    ).status,
  ).toBe(401);
  const oversized = await POST(
    new Request(`${origin}/api/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${c.token}` },
      body: 'x'.repeat(4 * 1024 * 1024 + 1),
    }),
  );
  expect(oversized.status).toBe(413);
  await call(c.token, 'create_team', {
    name: '',
    description: 'CONTROL_PRIVATE_ARGUMENT',
  });
  expect(
    log.mock.calls.some(([entry]: unknown[]) => {
      const e = JSON.parse(String(entry));
      return (
        e.event === 'MCP_TOOL' &&
        e.operation === 'create_team' &&
        e.outcome === 'error'
      );
    }),
  ).toBe(true);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(
    /CONTROL_|atlas_mcp_|token_hash/,
  );
});
