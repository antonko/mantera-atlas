import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { WebContext } from './catalog';
import {
  type DiagramLayout,
  type DiagramObject,
  type DiagramRelation,
  saveDiagramLayout,
} from './diagram-layout';
import { DomainError } from './errors';

export type {
  DiagramLayout,
  DiagramObject,
  DiagramRelation,
  Point,
} from './diagram-layout';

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
    edges AS (SELECT g.source_id AS source,g.target_id AS target,g.relation_type AS relation, g.purpose FROM graph_edges g
      JOIN members m ON m.id=g.source_id WHERE
      (g.relation_type='depends_on' AND EXISTS (SELECT 1 FROM services s WHERE s.id=g.target_id AND s.archived_at IS NULL))
      OR (g.relation_type='integrates_with' AND EXISTS (SELECT 1 FROM external_systems e WHERE e.id=g.target_id AND e.archived_at IS NULL))
      OR (g.relation_type='uses' AND EXISTS (SELECT 1 FROM data_resources r WHERE r.id=g.target_id AND r.archived_at IS NULL))),
    nodes AS (SELECT id, name, slug, 'Service' AS kind, true AS member, NULL AS product_name, service_kind, web_exposure, NULL AS data_kind, links FROM members UNION ALL
      SELECT s.id, s.name, s.slug, 'Service', false, p.name, s.kind, s.web_exposure, NULL, s.links FROM services s LEFT JOIN products p ON p.id=s.product_id
        WHERE s.id IN (SELECT target FROM edges WHERE relation='depends_on') AND s.id NOT IN (SELECT id FROM members) UNION ALL
      SELECT id, name, slug, 'DataResource', false, NULL, NULL, NULL, kind, links FROM data_resources WHERE id IN (SELECT target FROM edges WHERE relation='uses') UNION ALL
      SELECT id, name, slug, 'ExternalSystem', false, NULL, NULL, NULL, NULL, links FROM external_systems WHERE id IN (SELECT target FROM edges))
    SELECT COALESCE((SELECT jsonb_agg(nodes ORDER BY slug,id) FROM nodes),'[]') AS nodes,
      COALESCE((SELECT jsonb_agg(edges ORDER BY source,target) FROM edges),'[]') AS edges,
      COALESCE(d.revision,0) AS revision,
      CASE WHEN d.id IS NOT NULL THEN jsonb_build_object('viewport',d.viewport,'positions',
        COALESCE((SELECT jsonb_object_agg(n.object_id,jsonb_build_object('x',n.x,'y',n.y)) FROM diagram_nodes n WHERE n.diagram_id=d.id),'{}')) END AS layout
      FROM products p LEFT JOIN diagrams d ON d.object_id=p.id WHERE p.id=$1 AND p.archived_at IS NULL`,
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
  author: WebContext,
) {
  return saveDiagramLayout(
    pool,
    'products',
    productId,
    expected,
    input,
    author,
    readDiagram,
  );
}
