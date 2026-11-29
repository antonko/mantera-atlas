import type { Pool } from 'pg';
import { DomainError } from '@/server/domain/errors';
import { verifyWebSession } from './web-session';

export const chatSessionEnded = () =>
  new DomainError(401, {
    code: 'LOGIN_REQUIRED',
    message: 'Сеанс чата завершён. Войдите снова.',
  });

export async function requireChatSession(pool: Pool, token: string) {
  const session = await verifyWebSession(pool, token);
  if (session.kind === 'active') return session.user;
  if (session.kind === 'ended') throw chatSessionEnded();
  throw new DomainError(401, {
    code: 'CHAT_REFRESH_REQUIRED',
    message: 'Подтвердите доступ к Atlas через корпоративный вход.',
  });
}
