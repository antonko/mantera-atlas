import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { environmentGraph } from '@/server/db/environment-graph';
import type { WebContext } from './catalog';
import {
  type DiagramLayout,
  type DiagramObject,
  type DiagramRelation,
  saveDiagramLayout,
} from './diagram-layout';
import { DomainError } from './errors';
import { slugSchema } from './hosting-schema';

async function readDiagram(
  db: Pool | PoolClient,
  id: string,
  environment: string,
) {
  const {
    rows: [row],
  } = await db.query<{
    nodes: DiagramObject[];
    edges: DiagramRelation[];
    revision: number;
    layout: DiagramLayout | null;
  }>(
    `WITH ${environmentGraph('$2')}, center AS (
      SELECT id, name, slug, kind AS service_kind, web_exposure, links
      FROM configs WHERE id=$1 AND environment=$2),
    edges AS (
      SELECT g.source_id AS source, g.target_id AS target, g.target_type, g.relation_type AS relation, g.purpose
      FROM scoped_edges g JOIN center c ON c.id=g.source_id
      WHERE g.target_id<>c.id AND (
        (g.relation_type='depends_on' AND g.target_type='Service')
        OR (g.relation_type='integrates_with' AND g.target_type='ExternalSystem' AND EXISTS (SELECT 1 FROM external_systems e WHERE e.id=g.target_id AND e.archived_at IS NULL))
        OR (g.relation_type='uses' AND g.target_type='DataResource' AND EXISTS (SELECT 1 FROM data_resources r WHERE r.id=g.target_id AND r.archived_at IS NULL)))
      UNION ALL
      SELECT g.source_id, g.target_id, g.target_type, g.relation_type, g.purpose
      FROM scoped_edges g JOIN center c ON c.id=g.target_id
      JOIN configs s ON s.id=g.source_id
      WHERE g.relation_type='depends_on' AND g.target_type='Service' AND g.source_id<>c.id),
    neighbors AS (
      SELECT target AS id FROM edges WHERE relation='depends_on' AND source=$1
      UNION
      SELECT source FROM edges WHERE relation='depends_on' AND target=$1),
    placed AS (
      SELECT cf.id AS object_id, jsonb_build_object('id', h.id, 'name', h.name, 'kind', 'host', 'runtime', sh.runtime) AS item
      FROM service_hosts sh JOIN configs cf ON cf.service_id=sh.service_id AND cf.environment=sh.environment JOIN hosts h ON h.id=sh.host_id AND h.archived_at IS NULL
      WHERE cf.id IN (SELECT id FROM center UNION SELECT id FROM neighbors)
      UNION ALL
      SELECT cf.id, jsonb_build_object('id', k.id, 'name', k.name, 'kind', 'cluster', 'runtime', 'kubernetes')
      FROM service_clusters sc JOIN configs cf ON cf.service_id=sc.service_id AND cf.environment=sc.environment JOIN kubernetes_clusters k ON k.id=sc.kubernetes_cluster_id AND k.archived_at IS NULL
      WHERE cf.id IN (SELECT id FROM center UNION SELECT id FROM neighbors)
      UNION ALL
      SELECT r.id, jsonb_build_object('id', h.id, 'name', h.name, 'kind', 'host', 'runtime', NULL)
      FROM data_resources r JOIN hosts h ON h.id=r.host_id AND h.archived_at IS NULL
      WHERE r.id IN (SELECT target FROM edges WHERE relation='uses')
      UNION ALL
      SELECT r.id, jsonb_build_object('id', k.id, 'name', k.name, 'kind', 'cluster', 'runtime', 'kubernetes')
      FROM data_resources r JOIN kubernetes_clusters k ON k.id=r.kubernetes_cluster_id AND k.archived_at IS NULL
      WHERE r.id IN (SELECT target FROM edges WHERE relation='uses')),
    placements AS (
      SELECT object_id, jsonb_agg(item ORDER BY item->>'kind', item->>'name', item->>'id') AS hosts
      FROM placed GROUP BY object_id),
    nodes AS (
      SELECT c.id, c.name, c.slug, 'Service' AS kind, true AS member, true AS center, NULL::text AS product_name,
        c.service_kind, c.web_exposure, NULL::text AS data_kind, NULL::text AS runtime,
        COALESCE(pl.hosts, '[]'::jsonb) AS placements, c.links
      FROM center c LEFT JOIN placements pl ON pl.object_id=c.id
      UNION ALL
      SELECT s.id, s.name, s.slug, 'Service',
        true, false, NULL,
        s.kind, s.web_exposure, NULL, NULL, COALESCE(pl.hosts, '[]'::jsonb), s.links
      FROM configs s LEFT JOIN placements pl ON pl.object_id=s.id
      WHERE s.id IN (SELECT id FROM neighbors)
      UNION ALL
      SELECT id, name, slug, 'ExternalSystem', false, false, NULL, NULL, NULL, NULL, NULL, '[]'::jsonb, links
      FROM external_systems WHERE id IN (SELECT target FROM edges WHERE relation='integrates_with')
      UNION ALL
      SELECT r.id, r.name, r.slug, 'DataResource', false, false, NULL, NULL, NULL, r.kind, NULL,
        COALESCE(pl.hosts, '[]'::jsonb), r.links
      FROM data_resources r LEFT JOIN placements pl ON pl.object_id=r.id
      WHERE r.id IN (SELECT target FROM edges WHERE relation='uses'))
    SELECT COALESCE((SELECT jsonb_agg(to_jsonb(nodes)||coalesce((SELECT jsonb_build_object('environment',cf.environment,'service_id',cf.service_id) FROM configs cf WHERE cf.id=nodes.id),'{}'::jsonb) ORDER BY slug, id) FROM nodes),'[]') AS nodes,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('source', e.source, 'target', e.target, 'relation', e.relation, 'purpose', e.purpose) ORDER BY e.relation, e.target, e.source) FROM edges e),'[]') AS edges,
      COALESCE(d.revision,0) AS revision,
      CASE WHEN d.id IS NOT NULL THEN jsonb_build_object('viewport', d.viewport, 'positions',
        COALESCE((SELECT jsonb_object_agg(n.object_id, jsonb_build_object('x', n.x, 'y', n.y)) FROM diagram_nodes n WHERE n.diagram_id=d.id),'{}')) END AS layout
    FROM center c LEFT JOIN diagrams d ON d.environment=$2 AND d.object_id=c.id`,
    [id, slugSchema.parse(environment)],
  );
  if (!row)
    throw new DomainError(404, {
      code: 'NOT_FOUND',
      message: 'Сервис не найден',
    });
  return row;
}

export async function getServiceDiagram(
  pool: Pool,
  id: string,
  environment = 'production',
) {
  return readDiagram(pool, z.uuid().parse(id), environment);
}

export async function saveServiceLayout(
  pool: Pool,
  serviceId: string,
  expected: number,
  input: unknown,
  author: WebContext,
  environment = 'production',
) {
  return saveDiagramLayout(
    pool,
    'services',
    serviceId,
    expected,
    input,
    author,
    readDiagram,
    environment,
  );
}
