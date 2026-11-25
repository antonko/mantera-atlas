import type { Pool, PoolClient } from 'pg';
import {
  type ArchitectureSnapshot,
  projectArchitecture,
} from '@/server/domain/architecture';

import type { DiagramLayout } from '@/server/domain/diagram-layout';

export async function getArchitecture(pool: Pool | PoolClient) {
  const { rows } = await pool.query<
    ArchitectureSnapshot & { layout: DiagramLayout | null; revision: number }
  >(`
    WITH nodes AS (
      SELECT c.id, c.object_type AS kind, c.slug, c.name, c.links,
             s.kind AS service_kind, s.web_exposure, d.kind AS data_kind
      FROM catalog_objects c
      LEFT JOIN services s ON c.object_type='Service' AND s.id=c.id
      LEFT JOIN data_resources d ON c.object_type='DataResource' AND d.id=c.id
      WHERE c.archived_at IS NULL AND c.object_type IN ('Hosting','Host','KubernetesCluster','DataResource','Service')
    ), edges AS (
      SELECT g.source_id AS source, g.target_id AS target, g.relation_type AS relation, g.purpose, s.name AS source_name
      FROM graph_edges g JOIN nodes s ON s.id=g.source_id JOIN nodes t ON t.id=g.target_id
      WHERE g.relation_type IN ('hosted_in','runs_on','uses','depends_on')
    )
    SELECT COALESCE((SELECT jsonb_agg(nodes ORDER BY kind,name,id) FROM nodes),'[]') AS nodes,
      COALESCE((SELECT jsonb_agg(edges ORDER BY relation,source_name,source,target) FROM edges),'[]') AS edges,
      (SELECT jsonb_build_object('viewport',viewport,'positions',settings->'positions') FROM diagrams WHERE object_id IS NULL) AS layout,
      COALESCE((SELECT revision FROM diagrams WHERE object_id IS NULL),0) AS revision
  `);
  return {
    ...projectArchitecture(rows[0]),
    layout: rows[0].layout,
    revision: rows[0].revision,
  };
}
