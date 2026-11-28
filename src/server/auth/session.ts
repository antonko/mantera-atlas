import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import {
  type AccessLevel,
  isSessionToken,
  readSession,
  sessionMarker,
  tokenHash,
} from '@/server/db/auth';
import { getDatabasePool } from '@/server/db/client';
import { DomainError } from '@/server/domain/errors';

export const sessionCookie = 'atlas_session';
export async function currentSessionToken() {
  const token = (await cookies()).get(sessionCookie)?.value;
  return isSessionToken(token) ? token : undefined;
}
export const currentSession = cache(async () => {
  const token = await currentSessionToken();
  return token && (await readSession(getDatabasePool(), token));
});

export async function currentSessionMarker() {
  const token = await currentSessionToken();
  return token && sessionMarker(token);
}

export async function requireAccess(level: AccessLevel = 'reader') {
  const user = await currentSession();
  if (!user)
    throw new DomainError(401, {
      code: 'LOGIN_REQUIRED',
      message: 'Требуется вход в Atlas.',
    });
  if (level === 'editor' && user.access_level !== level)
    throw new DomainError(403, {
      code: 'FORBIDDEN',
      message: 'Для изменения требуется право записи.',
    });
  return user;
}

export async function requirePage() {
  const user = await currentSession();
  if (!user) {
    const path = (await headers()).get('x-atlas-path') ?? '/';
    const token = (await cookies()).get(sessionCookie)?.value;
    const refresh =
      token &&
      (
        await getDatabasePool().query(
          'SELECT 1 FROM atlas_sessions WHERE token_hash=$1 AND expires_at>clock_timestamp()',
          [tokenHash(token)],
        )
      ).rowCount;
    redirect(
      (refresh ? '/auth/login?refresh=1&returnTo=' : '/login?returnTo=') +
        encodeURIComponent(path),
    );
  }
  return user;
}

export async function editorContext() {
  const user = await requireAccess('editor');
  return {
    origin: 'web' as const,
    actor_user_id: user.id,
    actor_label: user.display_name,
  };
}
