import type { Pool, PoolClient } from 'pg';
import type { AccessLevel } from './auth';

export type McpGrant = {
  refresh_token_encrypted: string | null;
  access_level: AccessLevel | null;
  rights_valid_until: Date;
  decision_seq: string;
};

export async function saveMcpGrant(
  client: PoolClient,
  userId: string,
  grant: McpGrant,
) {
  await client.query(
    `INSERT INTO atlas_mcp_grants(user_id,refresh_token_encrypted,access_level,rights_valid_until,decision_seq)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id) DO UPDATE SET
    refresh_token_encrypted=excluded.refresh_token_encrypted,access_level=excluded.access_level,
    rights_valid_until=excluded.rights_valid_until,decision_seq=excluded.decision_seq
    WHERE atlas_mcp_grants.decision_seq<=excluded.decision_seq`,
    [
      userId,
      grant.refresh_token_encrypted,
      grant.access_level,
      grant.rights_valid_until,
      grant.decision_seq,
    ],
  );
}

export async function withMcpGrant<T>(
  pool: Pool,
  userId: string,
  operation: (
    client: PoolClient,
    grant: McpGrant | undefined,
    now: Date,
  ) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='5s'");
    const grant = (
      await client.query<McpGrant>(
        'SELECT * FROM atlas_mcp_grants WHERE user_id=$1 FOR UPDATE',
        [userId],
      )
    ).rows[0];
    const now = (
      await client.query<{ now: Date }>('SELECT clock_timestamp() AS now')
    ).rows[0].now;
    const result = await operation(client, grant, now);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function nextMcpDecision(client: PoolClient) {
  return (
    await client.query<{ seq: string }>(
      "SELECT nextval('oidc_attempts_seq_seq') AS seq",
    )
  ).rows[0].seq;
}
