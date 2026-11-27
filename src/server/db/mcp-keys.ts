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
