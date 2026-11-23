import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { DomainError } from './errors';

const coordinate = z.number().min(-10_000_000).max(10_000_000);
const point = z.strictObject({ x: coordinate, y: coordinate });
const layoutSchema = z.strictObject({
  positions: z.record(z.uuid(), point),
  viewport: point.extend({ zoom: z.number().min(0.05).max(3) }),
});
export type Point = z.infer<typeof point>;
export type DiagramLayout = z.infer<typeof layoutSchema>;
export type DiagramObject = {
  id: string;
  name: string;
  slug: string;
  kind: 'Service' | 'ExternalDependency';
};
export type DiagramRelation = { source: string; target: string };

async function readDiagram(db: Pool | PoolClient, id: string) {
  const {
    rows: [row],
  } = await db.query<{
    nodes: DiagramObject[];
    edges: DiagramRelation[];
    revision: number;
    layout: DiagramLayout | null;
  }>(
    `WITH members AS (SELECT id, name, slug FROM services WHERE product_id=$1 AND archived_at IS NULL),
    edges AS (SELECT g.source_id AS source,g.target_id AS target FROM graph_edges g
      JOIN members m ON m.id=g.source_id WHERE
      (g.relation_type='depends_on' AND g.target_id IN (SELECT id FROM members))
      OR (g.relation_type='integrates_with' AND EXISTS (SELECT 1 FROM external_dependencies e WHERE e.id=g.target_id AND e.archived_at IS NULL))),
    nodes AS (SELECT *, 'Service' AS kind FROM members UNION ALL
      SELECT id,name,slug,'ExternalDependency' FROM external_dependencies WHERE id IN (SELECT target FROM edges))
    SELECT COALESCE((SELECT jsonb_agg(nodes ORDER BY slug,id) FROM nodes),'[]') AS nodes,
      COALESCE((SELECT jsonb_agg(edges ORDER BY source,target) FROM edges),'[]') AS edges,
      COALESCE(d.revision,0) AS revision,
      CASE WHEN d.id IS NOT NULL THEN jsonb_build_object('viewport',d.viewport,'positions',
        COALESCE((SELECT jsonb_object_agg(n.object_id,jsonb_build_object('x',n.x,'y',n.y)) FROM diagram_nodes n WHERE n.diagram_id=d.id),'{}')) END AS layout
      FROM products p LEFT JOIN diagrams d ON d.object_id=p.id WHERE p.id=$1`,
    [id],
  );
  if (!row)
    throw new DomainError(404, {
      code: 'NOT_FOUND',
      message: 'Продукт не найден',
    });
  return row;
}
export async function getProductDiagram(pool: Pool, id: string) {
  return readDiagram(pool, z.uuid().parse(id));
}

export async function saveProductLayout(
  pool: Pool,
  productId: string,
  expected: number,
  input: unknown,
) {
  const id = z.uuid().parse(productId);
  z.number().int().nonnegative().parse(expected);
  const layout = layoutSchema.parse(input);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT id FROM products WHERE id=$1 FOR UPDATE', [id]);
    const current = await readDiagram(db, id);
    if (
      current.revision !== expected ||
      Object.keys(layout.positions).length !== current.nodes.length ||
      current.nodes.some((n) => !layout.positions[n.id])
    )
      throw new DomainError(409, {
        code: 'REVISION_CONFLICT',
        message: 'Схема изменилась. Загрузите актуальную версию.',
      });
    const {
      rows: [diagram],
    } = await db.query(
      `INSERT INTO diagrams(object_id,viewport) VALUES ($1,$2)
      ON CONFLICT(object_id) DO UPDATE SET revision=diagrams.revision+1, viewport=excluded.viewport, updated_at=now()
      RETURNING id,revision`,
      [id, layout.viewport],
    );
    await db.query('DELETE FROM diagram_nodes WHERE diagram_id=$1', [
      diagram.id,
    ]);
    await db.query(
      `INSERT INTO diagram_nodes(diagram_id,node_key,object_id,x,y)
      SELECT $1,'object:'||key,key::uuid,(value->>'x')::float8,(value->>'y')::float8 FROM jsonb_each($2)`,
      [diagram.id, layout.positions],
    );
    await db.query(
      `INSERT INTO audit_events(transaction_id,diagram_id,action,origin,actor_kind,revision,changed_fields,before,after)
      VALUES(gen_random_uuid(),$1,$2,'web','anonymous',$3,ARRAY['positions','viewport'],$4,$5)`,
      [
        diagram.id,
        expected ? 'update' : 'create',
        diagram.revision,
        current.layout,
        layout,
      ],
    );
    await db.query('COMMIT');
    return Number(diagram.revision);
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}
