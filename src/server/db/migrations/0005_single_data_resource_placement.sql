LOCK TABLE data_resources, data_resource_hosts, data_resource_clusters, external_dependencies IN ACCESS EXCLUSIVE MODE;
--> statement-breakpoint
DO $$
DECLARE
  conflicting_slugs text;
BEGIN
  SELECT string_agg(slug, ', ' ORDER BY slug) INTO conflicting_slugs
  FROM (
    SELECT r.slug
    FROM data_resources r
    WHERE num_nonnulls(r.cloud_account_id)
      + (SELECT count(*) FROM data_resource_hosts p WHERE p.data_resource_id = r.id)
      + (SELECT count(*) FROM data_resource_clusters p WHERE p.data_resource_id = r.id) > 1
    ORDER BY r.slug
    LIMIT 10
  ) conflicts;
  IF conflicting_slugs IS NOT NULL THEN
    RAISE EXCEPTION 'DataResource has multiple placements: %', conflicting_slugs
      USING ERRCODE = '23514';
  END IF;
END;
$$;
--> statement-breakpoint
ALTER TABLE "data_resources" ADD COLUMN "host_id" uuid;--> statement-breakpoint
ALTER TABLE "data_resources" ADD COLUMN "kubernetes_cluster_id" uuid;--> statement-breakpoint
ALTER TABLE "data_resources" ADD CONSTRAINT "data_resources_host_id_hosts_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."hosts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_resources" ADD CONSTRAINT "data_resources_kubernetes_cluster_id_kubernetes_clusters_id_fk" FOREIGN KEY ("kubernetes_cluster_id") REFERENCES "public"."kubernetes_clusters"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_resources_host_idx" ON "data_resources" USING btree ("host_id");--> statement-breakpoint
CREATE INDEX "data_resources_cluster_idx" ON "data_resources" USING btree ("kubernetes_cluster_id");--> statement-breakpoint
UPDATE data_resources r SET host_id = p.host_id
FROM data_resource_hosts p WHERE p.data_resource_id = r.id;
--> statement-breakpoint
UPDATE data_resources r SET kubernetes_cluster_id = p.kubernetes_cluster_id
FROM data_resource_clusters p WHERE p.data_resource_id = r.id;
--> statement-breakpoint
ALTER TABLE "data_resources" ADD CONSTRAINT "data_resource_single_placement" CHECK (num_nonnulls("data_resources"."cloud_account_id", "data_resources"."host_id", "data_resources"."kubernetes_cluster_id") <= 1);--> statement-breakpoint
WITH prior AS MATERIALIZED (
  SELECT d.id, d.cloud_account_id, to_jsonb(d) || jsonb_build_object(
    'created_at', to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'updated_at', to_char(d.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'archived_at', to_char(d.archived_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'external_keys', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('key', k.key, 'url', k.url) ORDER BY k.key)
      FROM external_keys k WHERE k.object_type = 'ExternalDependency' AND k.object_id = d.id
    ), '[]'::jsonb)
  ) AS snapshot
  FROM external_dependencies d WHERE d.cloud_account_id IS NOT NULL
), detached AS (
  UPDATE external_dependencies d
  SET cloud_account_id = NULL, revision = d.revision + 1, updated_at = clock_timestamp()
  FROM prior p WHERE d.id = p.id
  RETURNING d.id, d.revision, d.updated_at, p.cloud_account_id, p.snapshot
)
INSERT INTO audit_events (
  transaction_id, object_type, object_id, action, origin, actor_kind, actor_label,
  comment, revision, changed_fields, before, after, related_object_ids
)
SELECT gen_random_uuid(), 'ExternalDependency', id, 'update', 'import', 'system', 'migration-0005',
  'Убрана связь внешней зависимости с облачным аккаунтом', revision,
  ARRAY['cloud_account_id'], snapshot,
  (snapshot - 'cloud_account_id') || jsonb_build_object(
    'revision', revision,
    'updated_at', to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ), ARRAY[cloud_account_id]
FROM detached;
--> statement-breakpoint
DROP VIEW "public"."graph_edges";
--> statement-breakpoint
DROP TABLE "data_resource_hosts";
--> statement-breakpoint
DROP TABLE "data_resource_clusters";
--> statement-breakpoint
ALTER TABLE "external_dependencies" DROP COLUMN "cloud_account_id";
--> statement-breakpoint
CREATE VIEW "public"."graph_edges" AS (SELECT 'owned_by'::text AS relation_type,'CloudAccount'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM cloud_accounts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE cloud_account_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'KubernetesCluster'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM kubernetes_clusters WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'KubernetesCluster'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM kubernetes_clusters WHERE cloud_account_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'DataResource'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resources WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'DataResource'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resources WHERE cloud_account_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'ExternalDependency'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM external_dependencies WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'runs_on'::text AS relation_type,'DataResource'::text AS source_type,id AS source_id,'Host'::text AS target_type,host_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resources WHERE host_id IS NOT NULL UNION ALL SELECT 'runs_on'::text AS relation_type,'DataResource'::text AS source_type,id AS source_id,'KubernetesCluster'::text AS target_type,kubernetes_cluster_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resources WHERE kubernetes_cluster_id IS NOT NULL);
