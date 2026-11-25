import type { Pool } from 'pg';
import {
  type ArchitectureSnapshot,
  projectArchitecture,
} from '@/server/domain/architecture';

export async function getArchitecture(pool: Pool) {
  const { rows } = await pool.query<ArchitectureSnapshot>(`
    WITH nodes AS (
      SELECT id, object_type AS kind, slug, name FROM catalog_objects
      WHERE archived_at IS NULL AND object_type IN ('Hosting','Host','KubernetesCluster','DataResource','Service','Product','ExternalSystem')
    ), edges AS (
      SELECT g.source_id AS source, g.target_id AS target, g.relation_type AS relation, t.name AS target_name
      FROM graph_edges g JOIN nodes s ON s.id=g.source_id JOIN nodes t ON t.id=g.target_id
      WHERE g.relation_type IN ('hosted_in','runs_on','part_of','depends_on','uses','integrates_with')
    )
    SELECT COALESCE((SELECT jsonb_agg(nodes ORDER BY kind,name,id) FROM nodes),'[]') AS nodes,
      COALESCE((SELECT jsonb_agg(edges ORDER BY relation,target_name,target,source) FROM edges),'[]') AS edges
  `);
  return projectArchitecture(rows[0]);
}
