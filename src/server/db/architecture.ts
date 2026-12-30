import type { Pool, PoolClient } from 'pg';
import {
  type ArchitectureSnapshot,
  projectArchitecture,
} from '@/server/domain/architecture';
import type { DiagramLayout } from '@/server/domain/diagram-layout';
import { slugSchema } from '../domain/hosting-schema';
import { environmentGraph } from './environment-graph';

export async function getArchitecture(
  pool: Pool | PoolClient,
  environment = 'production',
) {
  const { rows } = await pool.query<
    ArchitectureSnapshot & {
      assigned: string[];
      layout: DiagramLayout | null;
      revision: number;
    }
  >(
    `
    WITH ${environmentGraph('$1')},
    displayed AS (
      SELECT * FROM configs WHERE environment=$1 OR id IN (
        SELECT source_id FROM scoped_edges WHERE relation_type='depends_on'
        UNION SELECT target_id FROM scoped_edges WHERE relation_type='depends_on')
    ), links AS (
      SELECT source_id,target_id,relation_type,purpose FROM scoped_edges WHERE relation_type IN ('uses','depends_on')
      UNION ALL SELECT d.id,g.target_id,g.relation_type,g.purpose FROM displayed d JOIN graph_edges g ON g.source_id=d.service_id AND g.environment=d.environment AND g.relation_type='runs_on'
      UNION ALL SELECT source_id,target_id,relation_type,purpose FROM graph_edges WHERE source_type<>'Service' AND relation_type IN ('runs_on','hosted_in')
    ), nodes AS (
      SELECT c.id,c.object_type AS kind,c.slug,c.name,c.links,NULL::text AS service_kind,NULL::text AS web_exposure,d.kind AS data_kind,NULL::text AS environment
      FROM catalog_objects c LEFT JOIN data_resources d ON d.id=c.id
      WHERE c.archived_at IS NULL AND c.object_type IN ('Hosting','Host','KubernetesCluster','DataResource')
      UNION ALL SELECT id,'Service',slug,name,links,kind,web_exposure,NULL,environment FROM displayed
    ), edges AS (
      SELECT g.source_id AS source, g.target_id AS target, g.relation_type AS relation, g.purpose, s.name AS source_name
      FROM links g JOIN nodes s ON s.id=g.source_id JOIN nodes t ON t.id=g.target_id
    )
    SELECT ARRAY(SELECT DISTINCT target_id FROM graph_edges WHERE environment IS NOT NULL AND relation_type IN ('uses','runs_on')) assigned,
      COALESCE((SELECT jsonb_agg(nodes ORDER BY kind,name,id) FROM nodes),'[]') AS nodes,
      COALESCE((SELECT jsonb_agg(edges ORDER BY relation,source_name,source,target) FROM edges),'[]') AS edges,
      (SELECT jsonb_build_object('viewport',viewport,'positions',settings->'positions') FROM diagrams WHERE object_id IS NULL AND environment=$1) AS layout,
      COALESCE((SELECT revision FROM diagrams WHERE object_id IS NULL AND environment=$1),0) AS revision
  `,
    [slugSchema.parse(environment)],
  );
  const { nodes, edges, assigned } = rows[0];
  return {
    ...projectArchitecture({ nodes, edges }, { environment, assigned }),
    layout: rows[0].layout,
    revision: rows[0].revision,
  };
}
