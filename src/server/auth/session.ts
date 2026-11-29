import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import {
  type AccessLevel,
  isSessionToken,
  sessionMarker,
} from '@/server/db/auth';
import { getDatabasePool } from '@/server/db/client';
import { DomainError } from '@/server/domain/errors';
import { verifyWebSession } from './web-session';

export const sessionCookie = 'atlas_session';
export async function currentSessionToken() {
  const token = (await cookies()).get(sessionCookie)?.value;
  return isSessionToken(token) ? token : undefined;
}
const currentWebSession = cache(async () => {
  const token = await currentSessionToken();
  return token
    ? verifyWebSession(getDatabasePool(), token)
    : ({ kind: 'ended' } as const);
});

export async function currentSession() {
  const session = await currentWebSession();
  return session.kind === 'active' ? session.user : undefined;
}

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
  const session = await currentWebSession();
  if (session.kind === 'active') return session.user;
  const path = (await headers()).get('x-atlas-path') ?? '/';
  const login =
    session.kind === 'refresh_required'
      ? '/auth/login?refresh=1&returnTo='
      : '/login?returnTo=';
  redirect(login + encodeURIComponent(path));
}

export async function editorContext() {
  const user = await requireAccess('editor');
  return {
    origin: 'web' as const,
    actor_user_id: user.id,
    actor_label: user.display_name,
  };
}
