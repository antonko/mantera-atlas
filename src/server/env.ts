import type { PoolConfig } from 'pg';

export type Environment = Record<string, string | undefined>;

export function oidcTokenEncryptionKey(env: Environment = process.env) {
  const value = env.OIDC_TOKEN_ENCRYPTION_KEY ?? '';
  if (
    !/^[\w-]{43}$/.test(value) ||
    Buffer.from(value, 'base64url').length !== 32
  )
    throw new Error('OIDC_TOKEN_ENCRYPTION_KEY_INVALID');
  return Buffer.from(value, 'base64url');
}

export function databaseConfig(
  name: 'DATABASE_URL' | 'TEST_DATABASE_URL',
  env: Environment = process.env,
): PoolConfig {
  if (!['development', 'test', 'production'].includes(env.APP_ENV ?? '')) {
    throw new Error('APP_ENV_INVALID');
  }
  try {
    const url = new URL(env[name] ?? '');
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      !url.username ||
      url.pathname.length < 2
    ) {
      throw new Error();
    }
    if (env.DB_HOST_OVERRIDE) {
      if (env.DB_HOST_OVERRIDE !== 'db' || env.APP_ENV === 'production')
        throw new Error();
      url.hostname = 'db';
    }
    return {
      connectionString: url.toString(),
      connectionTimeoutMillis: 1200,
      query_timeout: 1200,
      statement_timeout: 1200,
      max: 4,
    };
  } catch {
    throw new Error(`${name}_INVALID`);
  }
}

export function oidcConfig(env: Environment = process.env) {
  function required(key: string) {
    const value = env[key];
    if (!value?.trim()) throw new Error('OIDC_CONFIG_INVALID');
    return value;
  }
  const origin = required('ATLAS_ORIGIN');
  const issuer = required('OIDC_ISSUER');
  const local =
    env.APP_ENV === 'development' &&
    origin === 'http://localhost:3000' &&
    issuer === 'http://oidc.atlas.test:8080/atlas';
  try {
    const base = new URL(origin);
    const provider = new URL(issuer);
    if (
      base.origin !== origin ||
      provider.username ||
      provider.password ||
      provider.search ||
      provider.hash ||
      (!local && (base.protocol !== 'https:' || provider.protocol !== 'https:'))
    ) {
      throw new Error();
    }
  } catch {
    throw new Error('OIDC_CONFIG_INVALID');
  }
  const scopes = required('OIDC_SCOPES');
  const reader = required('OIDC_READER_GROUP');
  const editor = required('OIDC_EDITOR_GROUP');
  if (!scopes.split(/\s+/).includes('openid') || reader === editor)
    throw new Error('OIDC_CONFIG_INVALID');
  return {
    origin,
    issuer,
    local,
    scopes,
    reader,
    editor,
    clientId: required('OIDC_CLIENT_ID'),
    secret: required('OIDC_CLIENT_SECRET'),
    groupsClaim: required('OIDC_GROUPS_CLAIM'),
  };
}

export function chatConfig(env: Environment = process.env) {
  const defaultUrl = 'https://api.openai.com/v1';
  const url = new URL(env.ATLAS_CHAT_BASE_URL?.trim() || defaultUrl);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error('CHAT_CONFIG_INVALID');
  const baseURL = url.href.replace(/\/+$/, '');
  const model =
    env.ATLAS_CHAT_MODEL?.trim() ||
    (baseURL === defaultUrl ? 'gpt-5.4-mini-2026-03-17' : '');
  const apiKey = env.ATLAS_CHAT_API_KEY?.trim() || undefined;
  if (!model || (baseURL === defaultUrl && !apiKey))
    throw new Error('CHAT_CONFIG_INVALID');
  const proxy = env.ATLAS_CHAT_PROXY_URL?.trim();
  let proxyURL: string | undefined;
  if (proxy) {
    try {
      const url = new URL(proxy);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.pathname !== '/' ||
        url.search ||
        url.hash
      )
        throw new Error();
      proxyURL = url.href;
    } catch {
      throw new Error('CHAT_PROXY_CONFIG_INVALID');
    }
  }
  return { baseURL, model, apiKey, proxyURL };
}
