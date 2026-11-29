import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { saveMcpGrant } from './mcp-grants';

export type AccessLevel = 'reader' | 'editor';
export type Identity = { issuer: string; subject: string; name: string };
export type UserSession = {
  id: string;
  display_name: string;
  access_level: AccessLevel;
};
export const opaqueToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex');
export const isSessionToken = (token: string | undefined): token is string =>
  typeof token === 'string' && /^[\w-]{43}$/.test(token);
export const sessionMarker = (token: string) =>
  createHmac('sha256', token)
    .update('atlas/chat/session/v1')
    .digest('base64url');
export const sessionProposalKey = (token: string) =>
  createHmac('sha256', token).update('atlas/chat/proposal/v1').digest();
export type Attempt = {
  state: string;
  browser_hash: string;
  verifier: string;
  nonce: string;
  return_path: string;
  session_hash: string | null;
  started_at: Date;
  seq: string;
};

export async function beginAttempt(
  pool: Pool,
  data: Pick<
    Attempt,
    'state' | 'browser_hash' | 'verifier' | 'nonce' | 'return_path'
  >,
  sessionToken?: string,
) {
  await pool.query(
    "DELETE FROM oidc_attempts WHERE started_at <= now() - interval '5 minutes'",
  );
  await pool.query('DELETE FROM atlas_sessions WHERE expires_at <= now()');
  const inserted = await pool.query(
    `INSERT INTO oidc_attempts(state,browser_hash,verifier,nonce,return_path,session_hash)
    SELECT $1,$2,$3,$4,$5,$6 WHERE $6::text IS NULL OR EXISTS (SELECT 1 FROM atlas_sessions WHERE token_hash=$6 AND expires_at>clock_timestamp())`,
    [
      data.state,
      data.browser_hash,
      data.verifier,
      data.nonce,
      data.return_path,
      sessionToken ? tokenHash(sessionToken) : null,
    ],
  );
  if (!inserted.rowCount) throw new Error('SESSION_CHANGED');
}

export async function consumeAttempt(
  pool: Pool,
  state: string,
  browser: string,
) {
  return (
    await pool.query<Attempt>(
      `DELETE FROM oidc_attempts WHERE state=$1 AND browser_hash=$2
    AND started_at > now() - interval '5 minutes' RETURNING *`,
      [state, tokenHash(browser)],
    )
  ).rows[0];
}

export async function readSession(
  db: Pool | PoolClient,
  token: string,
  lock = false,
) {
  return (
    await db.query<UserSession>(
      `SELECT u.id,u.display_name,s.access_level FROM atlas_sessions s
    JOIN atlas_users u ON u.id=s.user_id WHERE token_hash=$1 AND clock_timestamp()<rights_valid_until
    AND clock_timestamp()<expires_at${lock ? ' FOR SHARE OF s' : ''}`,
      [tokenHash(token)],
    )
  ).rows[0];
}

export async function readLiveSessionIdentity(pool: Pool, token: string) {
  return (
    await pool.query<{ id: string; issuer: string; subject: string }>(
      `SELECT u.id,u.issuer,u.subject FROM atlas_sessions s
      JOIN atlas_users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.expires_at>clock_timestamp()`,
      [tokenHash(token)],
    )
  ).rows[0];
}

export async function applySessionRights(
  pool: Pool,
  token: string,
  userId: string,
  decision: { access_level: AccessLevel | null; decision_seq: string },
) {
  // Провайдерная блокировка уже освобождена. Сверяем решение с текущим grant.
  const currentDecision = `s.token_hash=$1 AND s.user_id=$2 AND s.expires_at>clock_timestamp()
    AND s.decision_seq<$3 AND g.user_id=s.user_id AND g.decision_seq=$3
    AND g.rights_valid_until>clock_timestamp()`;
  await pool.query(
    decision.access_level
      ? `UPDATE atlas_sessions s SET access_level=g.access_level,
        rights_valid_until=least(g.rights_valid_until,s.expires_at),decision_seq=g.decision_seq
        FROM atlas_mcp_grants g WHERE ${currentDecision} AND g.access_level IS NOT NULL`
      : `DELETE FROM atlas_sessions s USING atlas_mcp_grants g
        WHERE ${currentDecision} AND g.access_level IS NULL`,
    [tokenHash(token), userId, decision.decision_seq],
  );
}

export async function revokeSession(pool: Pool, token: string) {
  await pool.query('DELETE FROM atlas_sessions WHERE token_hash=$1', [
    tokenHash(token),
  ]);
}

export async function rejectRefresh(pool: Pool, attempt: Attempt) {
  await pool.query(
    'DELETE FROM atlas_sessions WHERE token_hash=$1 AND decision_seq<$2',
    [attempt.session_hash, attempt.seq],
  );
}

export async function acceptIdentity(
  pool: Pool,
  attempt: Attempt,
  identity: Identity,
  level: AccessLevel,
  tokenExpiry: number,
  original?: string,
  providerGrant?: string | null,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const until = new Date(
      Math.min(attempt.started_at.getTime() + 300_000, tokenExpiry * 1000),
    );
    let token = original;
    let session: { expires_at: Date; user_id?: string } | undefined;
    if (attempt.session_hash) {
      if (!token || tokenHash(token) !== attempt.session_hash)
        throw new Error('SESSION_CHANGED');
      session = (
        await client.query<{ user_id: string; expires_at: Date }>(
          `UPDATE atlas_sessions s SET access_level=$4, rights_valid_until=least($5,expires_at),decision_seq=$6
        FROM atlas_users u WHERE s.user_id=u.id AND u.issuer=$2 AND u.subject=$3 AND s.token_hash=$1 AND s.expires_at>clock_timestamp()
        AND $5::timestamptz>clock_timestamp() AND s.decision_seq<$6 RETURNING s.user_id,s.expires_at`,
          [
            attempt.session_hash,
            identity.issuer,
            identity.subject,
            level,
            until,
            attempt.seq,
          ],
        )
      ).rows[0];
      if (session)
        await client.query(
          'UPDATE atlas_users SET display_name=$2 WHERE id=$1',
          [session.user_id, identity.name],
        );
    } else {
      token = opaqueToken();
      const user = (
        await client.query(
          `INSERT INTO atlas_users (issuer,subject,display_name) VALUES ($1,$2,$3)
        ON CONFLICT (issuer,subject) DO UPDATE SET display_name=excluded.display_name RETURNING id`,
          [identity.issuer, identity.subject, identity.name],
        )
      ).rows[0];
      session = (
        await client.query<{ expires_at: Date }>(
          `INSERT INTO atlas_sessions(token_hash,user_id,access_level,rights_valid_until,expires_at,decision_seq)
        SELECT $1,$2,$3,$4,clock_timestamp()+interval '8 hours',$5 WHERE $4::timestamptz>clock_timestamp() RETURNING user_id,expires_at`,
          [tokenHash(token), user.id, level, until, attempt.seq],
        )
      ).rows[0];
    }
    if (!session) throw new Error('SESSION_CHANGED');
    if (providerGrant !== undefined && session.user_id)
      await saveMcpGrant(client, session.user_id, {
        refresh_token_encrypted: providerGrant,
        access_level: level,
        rights_valid_until: until,
        decision_seq: attempt.seq,
      });
    await client.query('COMMIT');
    return { token, expires: session.expires_at };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
