import type { Pool } from 'pg';
import type { atlasMcpKeys } from './schema';

type KeyMetadata = Pick<typeof atlasMcpKeys.$inferSelect, 'id' | 'created_at'>;

export async function readMcpKey(pool: Pool, userId: string) {
  return (
    await pool.query<KeyMetadata>(
      'SELECT id, created_at FROM atlas_mcp_keys WHERE user_id=$1',
      [userId],
    )
  ).rows[0];
}

export async function writeMcpKey(
  pool: Pool,
  userId: string,
  hash: string,
  expectedId: string | null,
) {
  return (
    expectedId === null
      ? await pool.query<KeyMetadata>(
          `INSERT INTO atlas_mcp_keys(user_id,token_hash) VALUES ($1,$2)
       ON CONFLICT (user_id) DO NOTHING RETURNING id,created_at`,
          [userId, hash],
        )
      : await pool.query<KeyMetadata>(
          `UPDATE atlas_mcp_keys SET token_hash=$2,id=gen_random_uuid(),created_at=clock_timestamp()
       WHERE user_id=$1 AND id=$3 RETURNING id,created_at`,
          [userId, hash, expectedId],
        )
  ).rows[0];
}

export async function deleteMcpKey(
  pool: Pool,
  userId: string,
  expectedId: string,
) {
  return (
    await pool.query(
      'DELETE FROM atlas_mcp_keys WHERE user_id=$1 AND id=$2 RETURNING id',
      [userId, expectedId],
    )
  ).rows[0];
}

export async function findMcpKey(pool: Pool, hash: string) {
  return (
    await pool.query<{
      id: string;
      user_id: string;
      display_name: string;
      issuer: string;
      subject: string;
    }>(
      `SELECT k.id,k.user_id,u.display_name,u.issuer,u.subject FROM atlas_mcp_keys k
     JOIN atlas_users u ON u.id=k.user_id WHERE k.token_hash=$1`,
      [hash],
    )
  ).rows[0];
}
