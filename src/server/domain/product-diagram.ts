import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type {
  dataResourceKinds,
  serviceKinds,
  serviceWebExposures,
} from './catalog-schema';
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
  kind: 'Service' | 'ExternalDependency' | 'DataResource';
  member: boolean;
  product_name: string | null;
  service_kind: (typeof serviceKinds)[number] | null;
  web_exposure: (typeof serviceWebExposures)[number] | null;
  data_kind: (typeof dataResourceKinds)[number] | null;
  links: { title: string; url: string }[];
};
export type DiagramRelation = {
  source: string;
  target: string;
  relation: 'depends_on' | 'integrates_with' | 'uses';
};

async function readDiagram(db: Pool | PoolClient, id: string) {
  const {
    rows: [row],
  } = await db.query<{
    nodes: DiagramObject[];
    edges: DiagramRelation[];
    revision: number;
    layout: DiagramLayout | null;
  }>(
    `WITH members AS (SELECT id, name, slug, kind AS service_kind, web_exposure, links FROM services WHERE product_id=$1 AND archived_at IS NULL),
    edges AS (SELECT g.source_id AS source,g.target_id AS target,g.relation_type AS relation FROM graph_edges g
      JOIN members m ON m.id=g.source_id WHERE
      (g.relation_type='depends_on' AND EXISTS (SELECT 1 FROM services s WHERE s.id=g.target_id AND s.archived_at IS NULL))
      OR (g.relation_type='integrates_with' AND EXISTS (SELECT 1 FROM external_dependencies e WHERE e.id=g.target_id AND e.archived_at IS NULL))
      OR (g.relation_type='uses' AND EXISTS (SELECT 1 FROM data_resources r WHERE r.id=g.target_id AND r.archived_at IS NULL))),
    nodes AS (SELECT id, name, slug, 'Service' AS kind, true AS member, NULL AS product_name, service_kind, web_exposure, NULL AS data_kind, links FROM members UNION ALL
      SELECT s.id, s.name, s.slug, 'Service', false, p.name, s.kind, s.web_exposure, NULL, s.links FROM services s LEFT JOIN products p ON p.id=s.product_id
        WHERE s.id IN (SELECT target FROM edges WHERE relation='depends_on') AND s.id NOT IN (SELECT id FROM members) UNION ALL
      SELECT id, name, slug, 'DataResource', false, NULL, NULL, NULL, kind, links FROM data_resources WHERE id IN (SELECT target FROM edges WHERE relation='uses') UNION ALL
      SELECT id, name, slug, 'ExternalDependency', false, NULL, NULL, NULL, NULL, links FROM external_dependencies WHERE id IN (SELECT target FROM edges))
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
