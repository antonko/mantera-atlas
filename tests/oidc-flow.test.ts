import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { POST as logout } from '@/app/auth/logout/route';
import { authenticateMcp } from '@/server/auth/mcp';
import { callback, login } from '@/server/auth/oidc';
import { readSession, tokenHash } from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import { issueMcpKey } from '@/server/domain/mcp-keys';

const pool = createPool('TEST_DATABASE_URL');
const issuer = 'https://identity.test';
const origin = 'https://atlas.test';
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const jwk = {
  ...publicKey.export({ format: 'jwk' }),
  kid: 'test',
  alg: 'RS256',
  use: 'sig',
};
let claims: Record<string, unknown>;
let authorization: URL;
let providerDown = false;
let invalidSignature = false;
let refreshCount = 0;
let currentRefresh = 'CONTROL_REFRESH_0';
let currentGroups = ['editors'];
let userInfoSubject = 'employee';
let invalidGrant = false;
let userInfoDown = false;
let onUserInfo: (() => Promise<void>) | undefined;
let log: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', process.env.TEST_DATABASE_URL);
  for (const [key, value] of Object.entries({
    ATLAS_ORIGIN: origin,
    OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: 'atlas',
    OIDC_CLIENT_SECRET: 'CONTROL_CLIENT_SECRET',
    OIDC_SCOPES: 'openid profile offline_access',
    OIDC_GROUPS_CLAIM: 'groups',
    OIDC_READER_GROUP: 'readers',
    OIDC_EDITOR_GROUP: 'editors',
  }))
    vi.stubEnv(key, value);
  await applyMigrations(pool);
  claims = {};
  providerDown = false;
  invalidSignature = false;
  refreshCount = 0;
  currentRefresh = 'CONTROL_REFRESH_0';
  currentGroups = ['editors'];
  userInfoSubject = 'employee';
  invalidGrant = false;
  userInfoDown = false;
  onUserInfo = undefined;
  vi.stubEnv('OIDC_TOKEN_ENCRYPTION_KEY', 'A'.repeat(43));
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
      if (providerDown) throw new Error('CONTROL_PROVIDER_BODY');
      const url = String(input);
      const json = (body: unknown) => Response.json(body);
      if (url.endsWith('/.well-known/openid-configuration'))
        return json({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          userinfo_endpoint: `${issuer}/userinfo`,
          jwks_uri: `${issuer}/jwks`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
          token_endpoint_auth_methods_supported: ['client_secret_post'],
        });
      if (url.endsWith('/jwks')) return json({ keys: [jwk] });
      if (url.endsWith('/userinfo')) {
        await onUserInfo?.();
        if (userInfoDown) throw new Error('CONTROL_USERINFO_SECRET');
        return json({ sub: userInfoSubject, groups: currentGroups });
      }
      if (url.endsWith('/token')) {
        const body = new URLSearchParams(String(options?.body));
        const refresh = body.get('grant_type') === 'refresh_token';
        if (refresh) {
          expect(body.get('refresh_token')).toBe(currentRefresh);
          if (invalidGrant)
            return Response.json(
              { error: 'invalid_grant', error_description: 'CONTROL_DISABLED' },
              { status: 400 },
            );
          currentRefresh = `CONTROL_REFRESH_${++refreshCount}`;
        } else {
          expect(
            createHash('sha256')
              .update(body.get('code_verifier') ?? '')
              .digest('base64url'),
          ).toBe(authorization.searchParams.get('code_challenge'));
          expect(body.get('redirect_uri')).toBe(`${origin}/auth/callback`);
        }
        const encode = (value: unknown) =>
          Buffer.from(JSON.stringify(value)).toString('base64url');
        const jwt = `${encode({ alg: 'RS256', kid: 'test' })}.${encode({
          iss: issuer,
          sub: 'employee',
          aud: 'atlas',
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 600,
          nonce: authorization.searchParams.get('nonce'),
          name: 'Сотрудник',
          groups: ['editors'],
          ...claims,
        })}`;
        const signature = sign('sha256', Buffer.from(jwt), privateKey);
        if (invalidSignature) signature[0] ^= 1;
        return json({
          access_token: 'CONTROL_ACCESS_TOKEN',
          token_type: 'Bearer',
          expires_in: 600,
          refresh_token: currentRefresh,
          id_token: `${jwt}.${signature.toString('base64url')}`,
        });
      }
      throw new Error('UNEXPECTED_PROVIDER_REQUEST');
    }),
  );
});
afterEach(() => {
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/CONTROL_|code=|state=/);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await getDatabasePool().end();
  await pool.end();
});

async function start(returnTo = '/services/shop-api?tab=history') {
  const response = await login(
    new NextRequest(
      `${origin}/auth/login?${new URLSearchParams({ returnTo })}`,
    ),
  );
  authorization = new URL(response.headers.get('location') ?? '');
  expect(authorization.origin).toBe(issuer);
  expect(authorization.searchParams.get('code_challenge_method')).toBe('S256');
  const binding = response.cookies.getAll()[0];
  expect(binding).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
  });
  const cookie = `${binding.name}=${binding.value}`;
  const request = (extra: Record<string, string> = {}, browser = cookie) =>
    new NextRequest(
      `${origin}/auth/callback?${new URLSearchParams({ state: authorization.searchParams.get('state') ?? '', code: 'CONTROL_CODE', ...extra })}`,
      { headers: { cookie: browser } },
    );
  return { request, cookie };
}
async function sessionCount() {
  return (
    await pool.query(
      'SELECT count(*)::int AS n FROM atlas_sessions WHERE expires_at>clock_timestamp()',
    )
  ).rows[0].n;
}

test('signed OIDC exchange returns to the tab, creates one session, and logout revokes it', async () => {
  const before = await sessionCount();
  const { request } = await start();
  const response = await callback(request());
  expect(response.headers.get('location')).toBe(
    '/services/shop-api?tab=history',
  );
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const session = response.cookies.get('atlas_session');
  expect(session).toBeDefined();
  if (!session) throw new Error('SESSION_MISSING');
  expect(await sessionCount()).toBe(before + 1);
  expect(await readSession(pool, session.value)).toMatchObject({
    display_name: 'Сотрудник',
    access_level: 'editor',
  });
  expect((await callback(request())).headers.get('location')).toContain(
    'error=invalid',
  );
  expect(await sessionCount()).toBe(before + 1);
  const logoutRequest = (requestOrigin: string) =>
    new NextRequest(`${origin}/auth/logout`, {
      method: 'POST',
      headers: {
        origin: requestOrigin,
        cookie: `atlas_session=${session.value}`,
      },
    });
  expect((await logout(logoutRequest('https://other.test'))).status).toBe(403);
  expect(await readSession(pool, session.value)).toBeDefined();
  expect((await logout(logoutRequest(origin))).headers.get('location')).toBe(
    '/login',
  );
  expect(await readSession(pool, session.value)).toBeUndefined();
});

test('callback rejects cancellation, browser mismatch, late attempts and unavailable IdP without sessions', async () => {
  const before = await sessionCount();
  let flow = await start();
  expect(
    (await callback(flow.request({}, ''))).headers.get('location'),
  ).toContain('error=invalid');
  expect(
    (await callback(flow.request({ error: 'access_denied' }))).headers.get(
      'location',
    ),
  ).toContain('error=cancelled');
  flow = await start();
  await pool.query(
    "UPDATE oidc_attempts SET started_at=now()-interval '5 minutes' WHERE state=$1",
    [authorization.searchParams.get('state')],
  );
  expect((await callback(flow.request())).headers.get('location')).toContain(
    'error=invalid',
  );
  flow = await start();
  providerDown = true;
  expect((await callback(flow.request())).headers.get('location')).toContain(
    'error=invalid',
  );
  expect(await sessionCount()).toBe(before);
});

test('ID token signature, nonce, issuer, audience, expiry and groups are checked before session creation', async () => {
  const before = await sessionCount();
  for (const invalid of [
    { nonce: 'other' },
    { iss: 'https://other.test' },
    { aud: 'other' },
    { exp: 1 },
    { groups: [] },
    { groups: 'editors' },
    { groups: ['editors', 1] },
  ]) {
    claims = invalid;
    const flow = await start();
    const response = await callback(flow.request());
    expect(response.cookies.get('atlas_session')).toBeUndefined();
    expect(response.headers.get('location')).toMatch(
      /error=(invalid|forbidden)/,
    );
  }
  claims = {};
  invalidSignature = true;
  const flow = await start('https://other.test');
  expect(
    (await callback(flow.request())).cookies.get('atlas_session'),
  ).toBeUndefined();
  expect(await sessionCount()).toBe(before);
  expect(
    (
      await pool.query(
        'SELECT count(*)::int AS n FROM atlas_sessions WHERE token_hash=$1',
        [tokenHash('CONTROL_ACCESS_TOKEN')],
      )
    ).rows[0].n,
  ).toBe(0);
});

test('signed email and name changes keep identity; equal emails never merge subjects', async () => {
  const ids = [];
  const subject = crypto.randomUUID();
  for (const identity of [
    { sub: subject, name: 'Первое имя', email: 'same@example.test' },
    { sub: subject, name: 'Новое имя', email: 'changed@example.test' },
    {
      sub: `${subject}-other`,
      name: 'Новое имя',
      email: 'changed@example.test',
    },
  ]) {
    claims = identity;
    const flow = await start();
    const response = await callback(flow.request());
    const token = response.cookies.get('atlas_session')?.value;
    if (!token) throw new Error('SESSION_MISSING');
    const user = await readSession(pool, token);
    expect(user?.display_name).toBe(identity.name);
    ids.push(user?.id);
  }
  expect(ids[0]).toBe(ids[1]);
  expect(ids[2]).not.toBe(ids[0]);
});

async function mcpCredential() {
  const { request } = await start();
  const response = await callback(request());
  const token = response.cookies.get('atlas_session')?.value;
  if (!token) throw new Error('SESSION_MISSING');
  const user = await readSession(pool, token);
  if (!user) throw new Error('USER_MISSING');
  await pool.query('DELETE FROM atlas_mcp_keys WHERE user_id=$1', [user.id]);
  const key = await issueMcpKey(pool, user.id, null);
  const expire = () =>
    pool.query(
      "UPDATE atlas_mcp_grants SET rights_valid_until=clock_timestamp()-interval '1 second' WHERE user_id=$1",
      [user.id],
    );
  return { user, key, expire, authorization: `Bearer ${key.token}` };
}

test('MCP refresh rotates once across concurrent requests and inherits fresh UserInfo groups without a web session', async () => {
  const c = await mcpCredential();
  const stored = (
    await pool.query('SELECT * FROM atlas_mcp_grants WHERE user_id=$1', [
      c.user.id,
    ])
  ).rows[0];
  expect(JSON.stringify(stored)).not.toMatch(/CONTROL_/);
  await pool.query('DELETE FROM atlas_sessions WHERE user_id=$1', [c.user.id]);
  await c.expire();
  currentGroups = ['readers'];
  const before = Date.now();
  const results = await Promise.all([
    authenticateMcp(pool, c.authorization),
    authenticateMcp(pool, c.authorization),
  ]);
  expect(results.map((r) => r.access_level)).toEqual(['reader', 'reader']);
  expect(refreshCount).toBe(1);
  const after = (
    await pool.query('SELECT * FROM atlas_mcp_grants WHERE user_id=$1', [
      c.user.id,
    ])
  ).rows[0];
  expect(after.refresh_token_encrypted).not.toBe(
    stored.refresh_token_encrypted,
  );
  expect(after.rights_valid_until.getTime()).toBeLessThanOrEqual(
    Date.now() + 300_000,
  );
  expect(after.rights_valid_until.getTime()).toBeGreaterThanOrEqual(
    before + 299_000,
  );
  await c.expire();
  currentGroups = [];
  await expect(authenticateMcp(pool, c.authorization)).rejects.toMatchObject({
    status: 403,
  });
  expect(refreshCount).toBe(2);
  currentGroups = ['editors'];
  await c.expire();
  expect((await authenticateMcp(pool, c.authorization)).access_level).toBe(
    'editor',
  );
  expect(refreshCount).toBe(3);
});

test('MCP provider failure, wrong subject, disabled user and missing encryption key fail closed without extending rights', async () => {
  const c = await mcpCredential();
  await c.expire();
  providerDown = true;
  await expect(authenticateMcp(pool, c.authorization)).rejects.toMatchObject({
    status: 503,
  });
  providerDown = false;
  userInfoSubject = 'other-person';
  await expect(authenticateMcp(pool, c.authorization)).rejects.toMatchObject({
    status: 503,
  });
  userInfoSubject = 'employee';
  userInfoDown = true;
  await expect(authenticateMcp(pool, c.authorization)).rejects.toMatchObject({
    status: 503,
  });
  userInfoDown = false;
  // Ротированный refresh сохранён даже при предыдущей ошибке UserInfo.
  expect((await authenticateMcp(pool, c.authorization)).access_level).toBe(
    'editor',
  );
  await c.expire();
  invalidGrant = true;
  await expect(authenticateMcp(pool, c.authorization)).rejects.toMatchObject({
    status: 403,
  });
  expect(
    (
      await pool.query(
        'SELECT refresh_token_encrypted FROM atlas_mcp_grants WHERE user_id=$1',
        [c.user.id],
      )
    ).rows[0].refresh_token_encrypted,
  ).toBeNull();
  invalidGrant = false;
  const fresh = await start();
  await callback(fresh.request());
  expect((await authenticateMcp(pool, c.authorization)).access_level).toBe(
    'editor',
  );
  const renewed = await mcpCredential();
  await renewed.expire();
  vi.stubEnv('OIDC_TOKEN_ENCRYPTION_KEY', 'B'.repeat(43));
  await expect(
    authenticateMcp(pool, renewed.authorization),
  ).rejects.toMatchObject({ status: 503 });
});

test('revocation during provider refresh wins before dispatch, and a stale callback cannot restore old MCP rights', async () => {
  const c = await mcpCredential();
  const pending = await start();
  await c.expire();
  currentGroups = ['readers'];
  await authenticateMcp(pool, c.authorization);
  // Callback начат раньше фонового обновления, поэтому его editor-группа не перетирает reader.
  await callback(pending.request());
  expect((await authenticateMcp(pool, c.authorization)).access_level).toBe(
    'reader',
  );
  await c.expire();
  onUserInfo = async () => {
    await pool.query('DELETE FROM atlas_mcp_keys WHERE user_id=$1', [
      c.user.id,
    ]);
  };
  await expect(authenticateMcp(pool, c.authorization)).rejects.toMatchObject({
    status: 401,
  });
});
