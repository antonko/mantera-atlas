import type { Pool } from 'pg';
import {
  applySessionRights,
  readLiveSessionIdentity,
  readSession,
  type UserSession,
} from '@/server/db/auth';
import { confirmProviderRights } from './provider-grant';

type WebSession =
  | { kind: 'active'; user: UserSession }
  | { kind: 'refresh_required' }
  | { kind: 'ended' };

export async function verifyWebSession(
  pool: Pool,
  token: string,
): Promise<WebSession> {
  const session = await readSession(pool, token);
  if (session) return { kind: 'active', user: session };
  const identity = await readLiveSessionIdentity(pool, token);
  if (!identity) return { kind: 'ended' };
  const decision = await confirmProviderRights(pool, identity.id, identity);
  if (decision.kind === 'confirmed')
    await applySessionRights(pool, token, identity.id, decision);
  const renewed = await readSession(pool, token);
  if (renewed) return { kind: 'active', user: renewed };
  return (await readLiveSessionIdentity(pool, token))
    ? { kind: 'refresh_required' }
    : { kind: 'ended' };
}
