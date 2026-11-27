import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { POST as logout } from '@/app/auth/logout/route';
import { callback, login } from '@/server/auth/oidc';
import { readSession, tokenHash } from '@/server/db/auth';
import { createPool, getDatabasePool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';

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
let log: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', process.env.TEST_DATABASE_URL);
  for (const [key, value] of Object.entries({
    ATLAS_ORIGIN: origin,
    OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: 'atlas',
    OIDC_CLIENT_SECRET: 'CONTROL_CLIENT_SECRET',
    OIDC_SCOPES: 'openid profile',
    OIDC_GROUPS_CLAIM: 'groups',
    OIDC_READER_GROUP: 'readers',
    OIDC_EDITOR_GROUP: 'editors',
  }))
    vi.stubEnv(key, value);
  await applyMigrations(pool);
  claims = {};
  providerDown = false;
  invalidSignature = false;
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
          jwks_uri: `${issuer}/jwks`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
          token_endpoint_auth_methods_supported: ['client_secret_post'],
        });
      if (url.endsWith('/jwks')) return json({ keys: [jwk] });
      if (url.endsWith('/token')) {
        const body = new URLSearchParams(String(options?.body));
        expect(
          createHash('sha256')
            .update(body.get('code_verifier') ?? '')
            .digest('base64url'),
        ).toBe(authorization.searchParams.get('code_challenge'));
        expect(body.get('redirect_uri')).toBe(`${origin}/auth/callback`);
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
  return (await pool.query('SELECT count(*)::int AS n FROM atlas_sessions'))
    .rows[0].n;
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
