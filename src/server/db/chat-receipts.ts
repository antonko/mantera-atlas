import type { Pool, PoolClient } from 'pg';
import type { chatReceipts } from './schema';

export type ChatReceipt = typeof chatReceipts.$inferSelect;

export async function findChatReceipt(
  db: Pool | PoolClient,
  session: string,
  id: string,
) {
  const { rows } = await db.query<ChatReceipt>(
    'SELECT * FROM chat_receipts WHERE session_hash=$1 AND request_id=$2',
    [session, id],
  );
  return rows[0];
}

export async function reserveChatReceipt(
  client: PoolClient,
  session: string,
  id: string,
  fingerprint: string,
) {
  const result = await client.query(
    `INSERT INTO chat_receipts(session_hash,request_id,fingerprint,state)
     VALUES ($1,$2,$3,'pending') ON CONFLICT (session_hash,request_id) DO NOTHING`,
    [session, id, fingerprint],
  );
  return result.rowCount === 1;
}

export async function finishChatReceipt(
  client: PoolClient,
  session: string,
  id: string,
  result: Pick<ChatReceipt, 'state'> &
    Partial<
      Pick<ChatReceipt, 'code' | 'transaction_id' | 'objects' | 'conflicts'>
    >,
) {
  const { rows } = await client.query<ChatReceipt>(
    `UPDATE chat_receipts SET state=$3,code=$4,transaction_id=$5,objects=$6,conflicts=$7
     WHERE session_hash=$1 AND request_id=$2 RETURNING *`,
    [
      session,
      id,
      result.state,
      result.code,
      result.transaction_id,
      result.objects && JSON.stringify(result.objects),
      result.conflicts && JSON.stringify(result.conflicts),
    ],
  );
  return rows[0];
}
