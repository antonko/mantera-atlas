import type { Pool } from 'pg';
import { tables } from '@/server/domain/catalog';
import type { CatalogEvent, ObjectType } from '@/server/domain/catalog-schema';

type CatalogObject = {
  object_type: ObjectType;
  name: string;
  slug: string;
};

const attentionLimit = 3;

export async function readOverviewCounts(pool: Pool) {
  const attentionQueries = Object.entries(tables).map(
    ([type, table]) =>
      `SELECT '${type}'::text AS object_type, id, name, slug, attention_note, updated_at
       FROM ${table} WHERE archived_at IS NULL AND needs_attention`,
  );
  const {
    rows: [overview],
  } = await pool.query<{
    counts: Partial<
      Record<ObjectType, { total: number; attention_total: number }>
    >;
    attention: (CatalogObject & {
      id: string;
      attention_note: string | null;
    })[];
  }>(`
    WITH counts AS (
      SELECT object_type, count(*)::int AS total,
             count(*) FILTER (WHERE needs_attention)::int AS attention_total
      FROM catalog_objects WHERE archived_at IS NULL GROUP BY object_type
    ), preview AS (
      SELECT * FROM (${attentionQueries.join(' UNION ALL ')}) AS marked
      ORDER BY updated_at DESC, object_type, id LIMIT ${attentionLimit}
    )
    SELECT
      COALESCE((SELECT jsonb_object_agg(object_type, to_jsonb(counts) - 'object_type') FROM counts), '{}') AS counts,
      COALESCE((SELECT jsonb_agg(to_jsonb(p) - 'updated_at' ORDER BY updated_at DESC, object_type, id)
                FROM preview p), '[]') AS attention
  `);

  return overview;
}

export async function readRecentlyChangedObjects(pool: Pool) {
  const { rows } = await pool.query<
    CatalogObject &
      Pick<CatalogEvent, 'actor_label' | 'actor_kind'> & {
        id: string;
        occurred_at: Date;
      }
  >(
    `
    SELECT o.id, o.object_type, o.name, o.slug,
           e.actor_label, e.actor_kind, e.occurred_at
    FROM (
      SELECT object_type, object_id, max(seq) AS seq
      FROM audit_events WHERE object_type = ANY($1::text[])
      GROUP BY object_type, object_id
    ) latest
    JOIN catalog_objects o ON o.object_type = latest.object_type AND o.id = latest.object_id
    JOIN audit_events e ON e.seq = latest.seq
    ORDER BY latest.seq DESC LIMIT 5
  `,
    [Object.keys(tables)],
  );
  return rows;
}
