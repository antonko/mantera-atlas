import { type NextRequest, NextResponse } from 'next/server';
import * as oidc from 'openid-client';
import {
  acceptIdentity,
  beginAttempt,
  consumeAttempt,
  opaqueToken,
  rejectRefresh,
  revokeSession,
  tokenHash,
} from '@/server/db/auth';
import { getDatabasePool } from '@/server/db/client';
import { oidcConfig } from '@/server/env';
import { logError } from '@/server/log-error';
import {
  accessLevel,
  discover,
  encryptProviderToken,
  identityBinding,
} from './provider';
import { sessionCookie } from './session';

export { accessLevel } from './provider';
export function returnPath(value: string | null, origin: string) {
  try {
    const url = new URL(value ?? '/', origin);
    return url.origin === origin && !url.pathname.startsWith('//')
      ? url.pathname + url.search
      : '/';
  } catch {
    return '/';
  }
}
function redirectTo(location: string) {
  return new NextResponse(null, {
    status: 303,
    headers: {
      Location: location,
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
function failure(reason: string, path = '/') {
  logError('OIDC_' + reason.toUpperCase(), new Error());
  return redirectTo(
    '/login?' + new URLSearchParams({ error: reason, returnTo: path }),
  );
}
function settings(config: ReturnType<typeof oidcConfig>) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: !config.local,
    path: '/',
  };
}
export async function login(request: NextRequest) {
  let path = '/';
  try {
    const config = oidcConfig();
    path = returnPath(
      request.nextUrl.searchParams.get('returnTo'),
      config.origin,
    );
    const refresh = request.nextUrl.searchParams.get('refresh') === '1';
    const original = request.cookies.get(sessionCookie)?.value;
    if (!refresh && original) await revokeSession(getDatabasePool(), original);
    if (refresh && !original) return failure('invalid', path);
    const client = await discover(config);
    const state = oidc.randomState(),
      nonce = oidc.randomNonce(),
      verifier = oidc.randomPKCECodeVerifier();
    const browser = opaqueToken();
    const url = oidc.buildAuthorizationUrl(client, {
      state,
      nonce,
      scope: config.scopes,
      redirect_uri: config.origin + '/auth/callback',
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      response_type: 'code',
    });
    await beginAttempt(
      getDatabasePool(),
      {
        state,
        nonce,
        verifier,
        browser_hash: tokenHash(browser),
        return_path: path,
      },
      refresh ? original : undefined,
    );
    const response = redirectTo(url.href);
    response.cookies.set('atlas_oidc_' + state, browser, {
      ...settings(config),
      maxAge: 300,
    });
    return response;
  } catch {
    return failure('connection', path);
  }
}

export async function callback(request: NextRequest) {
  try {
    const config = oidcConfig(),
      pool = getDatabasePool();
    const state = request.nextUrl.searchParams.get('state');
    if (!state || !/^[\w-]{32,128}$/.test(state)) return failure('invalid');
    const binding = 'atlas_oidc_' + state;
    const browser = request.cookies.get(binding)?.value;
    if (!browser) return failure('invalid');
    const attempt = await consumeAttempt(pool, state, browser);
    if (!attempt) return failure('invalid');
    let response: NextResponse;
    try {
      const client = await discover(config);
      const url = new URL('/auth/callback', config.origin);
      url.search = request.nextUrl.search;
      const tokens = await oidc.authorizationCodeGrant(client, url, {
        expectedState: state,
        expectedNonce: attempt.nonce,
        pkceCodeVerifier: attempt.verifier,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims || claims.iss !== config.issuer || !claims.sub)
        throw new Error();
      const level = accessLevel(
        claims[config.groupsClaim],
        config.reader,
        config.editor,
      );
      if (!level) {
        await rejectRefresh(pool, attempt);
        response = failure('forbidden', attempt.return_path);
      } else {
        const name =
          typeof claims.name === 'string' && claims.name.trim()
            ? claims.name.trim()
            : claims.sub;
        let providerGrant: string | null = null;
        if (tokens.refresh_token && process.env.OIDC_TOKEN_ENCRYPTION_KEY) {
          try {
            providerGrant = encryptProviderToken(
              tokens.refresh_token,
              identityBinding({ issuer: claims.iss, subject: claims.sub }),
            );
          } catch (error) {
            logError('MCP_GRANT_ENCRYPTION_FAILED', error);
          }
        }
        const session = await acceptIdentity(
          pool,
          attempt,
          { issuer: claims.iss, subject: claims.sub, name },
          level,
          claims.exp,
          request.cookies.get(sessionCookie)?.value,
          providerGrant,
        );
        response = redirectTo(attempt.return_path);
        response.cookies.set(sessionCookie, session.token, {
          ...settings(config),
          expires: session.expires,
        });
      }
    } catch (error) {
      logError('OIDC_CALLBACK_FAILED', error);
      await rejectRefresh(pool, attempt);
      response = failure(
        request.nextUrl.searchParams.get('error') === 'access_denied'
          ? 'cancelled'
          : 'invalid',
        attempt.return_path,
      );
    }
    response.cookies.set(binding, '', { ...settings(config), maxAge: 0 });
    return response;
  } catch {
    return failure('connection');
  }
}
