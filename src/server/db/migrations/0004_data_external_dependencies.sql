CREATE TABLE "data_resource_clusters" (
	"data_resource_id" uuid NOT NULL,
	"kubernetes_cluster_id" uuid NOT NULL,
	CONSTRAINT "data_resource_clusters_data_resource_id_kubernetes_cluster_id_pk" PRIMARY KEY("data_resource_id","kubernetes_cluster_id")
);
--> statement-breakpoint
CREATE TABLE "data_resource_hosts" (
	"data_resource_id" uuid NOT NULL,
	"host_id" uuid NOT NULL,
	CONSTRAINT "data_resource_hosts_data_resource_id_host_id_pk" PRIMARY KEY("data_resource_id","host_id")
);
--> statement-breakpoint
CREATE TABLE "data_resources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"lifecycle" text DEFAULT 'active' NOT NULL,
	"criticality" text,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"owner_team_id" uuid,
	"cloud_account_id" uuid,
	"kind" text NOT NULL,
	"stack" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cloud_scope" text,
	CONSTRAINT "data_resources_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "external_dependencies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"lifecycle" text DEFAULT 'active' NOT NULL,
	"criticality" text,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"owner_team_id" uuid,
	"cloud_account_id" uuid,
	CONSTRAINT "external_dependencies_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "kubernetes_clusters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"lifecycle" text DEFAULT 'active' NOT NULL,
	"criticality" text,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"owner_team_id" uuid,
	"cloud_account_id" uuid,
	"management" text,
	"stack" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cloud_scope" text,
	CONSTRAINT "kubernetes_clusters_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
DROP VIEW "public"."catalog_objects";--> statement-breakpoint
DROP VIEW "public"."graph_edges";--> statement-breakpoint
ALTER TABLE "data_resource_clusters" ADD CONSTRAINT "data_resource_clusters_data_resource_id_data_resources_id_fk" FOREIGN KEY ("data_resource_id") REFERENCES "public"."data_resources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_resource_clusters" ADD CONSTRAINT "data_resource_clusters_kubernetes_cluster_id_kubernetes_clusters_id_fk" FOREIGN KEY ("kubernetes_cluster_id") REFERENCES "public"."kubernetes_clusters"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_resource_hosts" ADD CONSTRAINT "data_resource_hosts_data_resource_id_data_resources_id_fk" FOREIGN KEY ("data_resource_id") REFERENCES "public"."data_resources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_resource_hosts" ADD CONSTRAINT "data_resource_hosts_host_id_hosts_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."hosts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_resources" ADD CONSTRAINT "data_resources_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_resources" ADD CONSTRAINT "data_resources_cloud_account_id_cloud_accounts_id_fk" FOREIGN KEY ("cloud_account_id") REFERENCES "public"."cloud_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_dependencies" ADD CONSTRAINT "external_dependencies_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_dependencies" ADD CONSTRAINT "external_dependencies_cloud_account_id_cloud_accounts_id_fk" FOREIGN KEY ("cloud_account_id") REFERENCES "public"."cloud_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kubernetes_clusters" ADD CONSTRAINT "kubernetes_clusters_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kubernetes_clusters" ADD CONSTRAINT "kubernetes_clusters_cloud_account_id_cloud_accounts_id_fk" FOREIGN KEY ("cloud_account_id") REFERENCES "public"."cloud_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_resource_clusters_cluster_idx" ON "data_resource_clusters" USING btree ("kubernetes_cluster_id");--> statement-breakpoint
CREATE INDEX "data_resource_hosts_host_idx" ON "data_resource_hosts" USING btree ("host_id");--> statement-breakpoint
CREATE VIEW "public"."catalog_objects" AS (SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'CloudAccount'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.provider,c.account_identifier,c.billing_entity,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='CloudAccount' AND b.object_id=c.id)) AS search_text FROM cloud_accounts c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Team'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.contact,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Team' AND b.object_id=c.id)) AS search_text FROM teams c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Host'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.hostname,array_to_string(c.ip_addresses,' '),(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e),c.cloud_scope,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Host' AND b.object_id=c.id)) AS search_text FROM hosts c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Repository'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.url,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Repository' AND b.object_id=c.id)) AS search_text FROM repositories c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'KubernetesCluster'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e),c.cloud_scope,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='KubernetesCluster' AND b.object_id=c.id)) AS search_text FROM kubernetes_clusters c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'DataResource'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.kind,(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e),c.cloud_scope,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='DataResource' AND b.object_id=c.id)) AS search_text FROM data_resources c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'ExternalDependency'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='ExternalDependency' AND b.object_id=c.id)) AS search_text FROM external_dependencies c);--> statement-breakpoint
CREATE VIEW "public"."graph_edges" AS (SELECT 'owned_by'::text AS relation_type,'CloudAccount'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM cloud_accounts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE cloud_account_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'KubernetesCluster'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM kubernetes_clusters WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'KubernetesCluster'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM kubernetes_clusters WHERE cloud_account_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'DataResource'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resources WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'DataResource'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resources WHERE cloud_account_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'ExternalDependency'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM external_dependencies WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'ExternalDependency'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM external_dependencies WHERE cloud_account_id IS NOT NULL UNION ALL SELECT 'runs_on'::text AS relation_type,'DataResource'::text AS source_type,data_resource_id AS source_id,'Host'::text AS target_type,host_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resource_hosts WHERE host_id IS NOT NULL UNION ALL SELECT 'runs_on'::text AS relation_type,'DataResource'::text AS source_type,data_resource_id AS source_id,'KubernetesCluster'::text AS target_type,kubernetes_cluster_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resource_clusters WHERE kubernetes_cluster_id IS NOT NULL);