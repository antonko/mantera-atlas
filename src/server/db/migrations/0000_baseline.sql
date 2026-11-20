CREATE TABLE "audit_events" (
	"event_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "audit_events_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"object_type" text,
	"object_id" uuid,
	"diagram_id" uuid,
	"related_object_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"action" text NOT NULL,
	"origin" text NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_label" text,
	"comment" text,
	"revision" integer NOT NULL,
	"reverted_to_revision" integer,
	"changed_fields" text[] NOT NULL,
	"before" jsonb,
	"after" jsonb NOT NULL,
	CONSTRAINT "audit_seq" UNIQUE("seq"),
	CONSTRAINT "audit_target" CHECK (("audit_events"."object_type" IS NOT NULL AND "audit_events"."object_id" IS NOT NULL AND "audit_events"."diagram_id" IS NULL) OR ("audit_events"."object_type" IS NULL AND "audit_events"."object_id" IS NULL AND "audit_events"."diagram_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "cloud_accounts" (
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
	"provider" text NOT NULL,
	"account_identifier" text,
	"organization_id" uuid,
	CONSTRAINT "cloud_accounts_slug_unique" UNIQUE("slug")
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
	"host_id" uuid,
	"kubernetes_cluster_id" uuid,
	"kind" text NOT NULL,
	"stack" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cloud_scope" text,
	CONSTRAINT "data_resources_slug_unique" UNIQUE("slug"),
	CONSTRAINT "data_resource_single_placement" CHECK (num_nonnulls("data_resources"."cloud_account_id", "data_resources"."host_id", "data_resources"."kubernetes_cluster_id") <= 1)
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
	"organization_id" uuid,
	CONSTRAINT "external_dependencies_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "external_keys" (
	"key" text PRIMARY KEY NOT NULL,
	"object_type" text NOT NULL,
	"object_id" uuid NOT NULL,
	"url" text
);
--> statement-breakpoint
CREATE TABLE "hosts" (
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
	"kind" text,
	"hostname" text,
	"ip_addresses" "inet"[] DEFAULT '{}'::inet[] NOT NULL,
	"stack" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cloud_scope" text,
	CONSTRAINT "hosts_slug_unique" UNIQUE("slug")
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
CREATE TABLE "organizations" (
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
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "products" (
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
	"customer_organization_id" uuid,
	CONSTRAINT "products_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "repositories" (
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
	"url" text NOT NULL,
	"kind" text,
	"default_branch" text,
	CONSTRAINT "repositories_slug_unique" UNIQUE("slug"),
	CONSTRAINT "repositories_url_unique" UNIQUE("url")
);
--> statement-breakpoint
CREATE TABLE "service_clusters" (
	"service_id" uuid NOT NULL,
	"kubernetes_cluster_id" uuid NOT NULL,
	CONSTRAINT "service_clusters_service_id_kubernetes_cluster_id_pk" PRIMARY KEY("service_id","kubernetes_cluster_id")
);
--> statement-breakpoint
CREATE TABLE "service_data_resources" (
	"service_id" uuid NOT NULL,
	"data_resource_id" uuid NOT NULL,
	"required" boolean,
	"purpose" text,
	CONSTRAINT "service_data_resources_service_id_data_resource_id_pk" PRIMARY KEY("service_id","data_resource_id")
);
--> statement-breakpoint
CREATE TABLE "service_dependencies" (
	"service_id" uuid NOT NULL,
	"depends_on_service_id" uuid NOT NULL,
	"required" boolean,
	"purpose" text,
	"protocol" text,
	CONSTRAINT "service_dependencies_service_id_depends_on_service_id_pk" PRIMARY KEY("service_id","depends_on_service_id"),
	CONSTRAINT "service_dependency_no_self" CHECK ("service_dependencies"."service_id" <> "service_dependencies"."depends_on_service_id")
);
--> statement-breakpoint
CREATE TABLE "service_hosts" (
	"service_id" uuid NOT NULL,
	"host_id" uuid NOT NULL,
	"runtime" text,
	CONSTRAINT "service_hosts_service_id_host_id_pk" PRIMARY KEY("service_id","host_id")
);
--> statement-breakpoint
CREATE TABLE "service_integrations" (
	"service_id" uuid NOT NULL,
	"external_dependency_id" uuid NOT NULL,
	"required" boolean,
	"purpose" text,
	"protocol" text,
	CONSTRAINT "service_integrations_service_id_external_dependency_id_pk" PRIMARY KEY("service_id","external_dependency_id")
);
--> statement-breakpoint
CREATE TABLE "service_repositories" (
	"service_id" uuid NOT NULL,
	"repository_id" uuid NOT NULL,
	CONSTRAINT "service_repositories_service_id_repository_id_pk" PRIMARY KEY("service_id","repository_id")
);
--> statement-breakpoint
CREATE TABLE "services" (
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
	"product_id" uuid,
	"kind" text,
	"stack" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "services_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "teams" (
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
	"contact" text,
	"organization_id" uuid,
	CONSTRAINT "teams_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "cloud_accounts" ADD CONSTRAINT "cloud_accounts_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cloud_accounts" ADD CONSTRAINT "cloud_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_resources" ADD CONSTRAINT "data_resources_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_resources" ADD CONSTRAINT "data_resources_cloud_account_id_cloud_accounts_id_fk" FOREIGN KEY ("cloud_account_id") REFERENCES "public"."cloud_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_resources" ADD CONSTRAINT "data_resources_host_id_hosts_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."hosts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_resources" ADD CONSTRAINT "data_resources_kubernetes_cluster_id_kubernetes_clusters_id_fk" FOREIGN KEY ("kubernetes_cluster_id") REFERENCES "public"."kubernetes_clusters"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_dependencies" ADD CONSTRAINT "external_dependencies_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_dependencies" ADD CONSTRAINT "external_dependencies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosts" ADD CONSTRAINT "hosts_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosts" ADD CONSTRAINT "hosts_cloud_account_id_cloud_accounts_id_fk" FOREIGN KEY ("cloud_account_id") REFERENCES "public"."cloud_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kubernetes_clusters" ADD CONSTRAINT "kubernetes_clusters_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kubernetes_clusters" ADD CONSTRAINT "kubernetes_clusters_cloud_account_id_cloud_accounts_id_fk" FOREIGN KEY ("cloud_account_id") REFERENCES "public"."cloud_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_customer_organization_id_organizations_id_fk" FOREIGN KEY ("customer_organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_clusters" ADD CONSTRAINT "service_clusters_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_clusters" ADD CONSTRAINT "service_clusters_kubernetes_cluster_id_kubernetes_clusters_id_fk" FOREIGN KEY ("kubernetes_cluster_id") REFERENCES "public"."kubernetes_clusters"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_data_resources" ADD CONSTRAINT "service_data_resources_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_data_resources" ADD CONSTRAINT "service_data_resources_data_resource_id_data_resources_id_fk" FOREIGN KEY ("data_resource_id") REFERENCES "public"."data_resources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_dependencies" ADD CONSTRAINT "service_dependencies_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_dependencies" ADD CONSTRAINT "service_dependencies_depends_on_service_id_services_id_fk" FOREIGN KEY ("depends_on_service_id") REFERENCES "public"."services"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_hosts" ADD CONSTRAINT "service_hosts_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_hosts" ADD CONSTRAINT "service_hosts_host_id_hosts_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."hosts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_integrations" ADD CONSTRAINT "service_integrations_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_integrations" ADD CONSTRAINT "service_integrations_external_dependency_id_external_dependencies_id_fk" FOREIGN KEY ("external_dependency_id") REFERENCES "public"."external_dependencies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_repositories" ADD CONSTRAINT "service_repositories_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_repositories" ADD CONSTRAINT "service_repositories_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_object" ON "audit_events" USING btree ("object_type","object_id");--> statement-breakpoint
CREATE INDEX "audit_diagram" ON "audit_events" USING btree ("diagram_id");--> statement-breakpoint
CREATE INDEX "audit_transaction" ON "audit_events" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "audit_related" ON "audit_events" USING gin ("related_object_ids");--> statement-breakpoint
CREATE INDEX "cloud_accounts_organization_idx" ON "cloud_accounts" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "data_resources_host_idx" ON "data_resources" USING btree ("host_id");--> statement-breakpoint
CREATE INDEX "data_resources_cluster_idx" ON "data_resources" USING btree ("kubernetes_cluster_id");--> statement-breakpoint
CREATE INDEX "external_dependencies_organization_idx" ON "external_dependencies" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "external_key_owner" ON "external_keys" USING btree ("object_type","object_id");--> statement-breakpoint
CREATE INDEX "products_owner_idx" ON "products" USING btree ("owner_team_id");--> statement-breakpoint
CREATE INDEX "products_customer_idx" ON "products" USING btree ("customer_organization_id");--> statement-breakpoint
CREATE INDEX "service_clusters_target_idx" ON "service_clusters" USING btree ("kubernetes_cluster_id");--> statement-breakpoint
CREATE INDEX "service_data_resources_target_idx" ON "service_data_resources" USING btree ("data_resource_id");--> statement-breakpoint
CREATE INDEX "service_dependencies_target_idx" ON "service_dependencies" USING btree ("depends_on_service_id");--> statement-breakpoint
CREATE INDEX "service_hosts_target_idx" ON "service_hosts" USING btree ("host_id");--> statement-breakpoint
CREATE INDEX "service_integrations_target_idx" ON "service_integrations" USING btree ("external_dependency_id");--> statement-breakpoint
CREATE INDEX "service_repositories_target_idx" ON "service_repositories" USING btree ("repository_id");--> statement-breakpoint
CREATE INDEX "services_product_idx" ON "services" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "services_owner_idx" ON "services" USING btree ("owner_team_id");--> statement-breakpoint
CREATE INDEX "teams_organization_idx" ON "teams" USING btree ("organization_id");--> statement-breakpoint
CREATE VIEW "public"."catalog_objects" AS (SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'CloudAccount'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.provider,c.account_identifier,(SELECT name FROM organizations WHERE id=c.organization_id),(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='CloudAccount' AND b.object_id=c.id)) AS search_text FROM cloud_accounts c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Team'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.contact,(SELECT name FROM organizations WHERE id=c.organization_id),(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Team' AND b.object_id=c.id)) AS search_text FROM teams c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Organization'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Organization' AND b.object_id=c.id)) AS search_text FROM organizations c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Product'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,(SELECT name FROM organizations WHERE id=c.customer_organization_id),(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Product' AND b.object_id=c.id)) AS search_text FROM products c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Service'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.kind,(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e),(SELECT name FROM products WHERE id=c.product_id),(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Service' AND b.object_id=c.id)) AS search_text FROM services c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Host'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.hostname,array_to_string(c.ip_addresses,' '),(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e),c.cloud_scope,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Host' AND b.object_id=c.id)) AS search_text FROM hosts c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Repository'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.url,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Repository' AND b.object_id=c.id)) AS search_text FROM repositories c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'KubernetesCluster'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e),c.cloud_scope,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='KubernetesCluster' AND b.object_id=c.id)) AS search_text FROM kubernetes_clusters c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'DataResource'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.kind,(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e),c.cloud_scope,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='DataResource' AND b.object_id=c.id)) AS search_text FROM data_resources c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'ExternalDependency'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,(SELECT name FROM organizations WHERE id=c.organization_id),(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='ExternalDependency' AND b.object_id=c.id)) AS search_text FROM external_dependencies c);--> statement-breakpoint
CREATE VIEW "public"."graph_edges" AS (SELECT 'owned_by'::text AS relation_type,'Product'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM products WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'commissioned_by'::text AS relation_type,'Product'::text AS source_type,id AS source_id,'Organization'::text AS target_type,customer_organization_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM products WHERE customer_organization_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'Service'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM services WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'part_of'::text AS relation_type,'Service'::text AS source_type,id AS source_id,'Product'::text AS target_type,product_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM services WHERE product_id IS NOT NULL UNION ALL SELECT 'source_in'::text AS relation_type,'Service'::text AS source_type,service_id AS source_id,'Repository'::text AS target_type,repository_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM service_repositories WHERE repository_id IS NOT NULL UNION ALL SELECT 'runs_on'::text AS relation_type,'Service'::text AS source_type,service_id AS source_id,'Host'::text AS target_type,host_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,runtime AS runtime FROM service_hosts WHERE host_id IS NOT NULL UNION ALL SELECT 'runs_on'::text AS relation_type,'Service'::text AS source_type,service_id AS source_id,'KubernetesCluster'::text AS target_type,kubernetes_cluster_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,'kubernetes'::text AS runtime FROM service_clusters WHERE kubernetes_cluster_id IS NOT NULL UNION ALL SELECT 'uses'::text AS relation_type,'Service'::text AS source_type,service_id AS source_id,'DataResource'::text AS target_type,data_resource_id AS target_id,required AS required,purpose AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM service_data_resources WHERE data_resource_id IS NOT NULL UNION ALL SELECT 'integrates_with'::text AS relation_type,'Service'::text AS source_type,service_id AS source_id,'ExternalDependency'::text AS target_type,external_dependency_id AS target_id,required AS required,purpose AS purpose,protocol AS protocol,NULL::text AS runtime FROM service_integrations WHERE external_dependency_id IS NOT NULL UNION ALL SELECT 'depends_on'::text AS relation_type,'Service'::text AS source_type,service_id AS source_id,'Service'::text AS target_type,depends_on_service_id AS target_id,required AS required,purpose AS purpose,protocol AS protocol,NULL::text AS runtime FROM service_dependencies WHERE depends_on_service_id IS NOT NULL UNION ALL SELECT 'belongs_to_organization'::text AS relation_type,'Team'::text AS source_type,id AS source_id,'Organization'::text AS target_type,organization_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM teams WHERE organization_id IS NOT NULL UNION ALL SELECT 'legally_owned_by'::text AS relation_type,'CloudAccount'::text AS source_type,id AS source_id,'Organization'::text AS target_type,organization_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM cloud_accounts WHERE organization_id IS NOT NULL UNION ALL SELECT 'legally_owned_by'::text AS relation_type,'ExternalDependency'::text AS source_type,id AS source_id,'Organization'::text AS target_type,organization_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM external_dependencies WHERE organization_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'CloudAccount'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM cloud_accounts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE cloud_account_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'KubernetesCluster'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM kubernetes_clusters WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'KubernetesCluster'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM kubernetes_clusters WHERE cloud_account_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'DataResource'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resources WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'DataResource'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resources WHERE cloud_account_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'ExternalDependency'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM external_dependencies WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'runs_on'::text AS relation_type,'DataResource'::text AS source_type,id AS source_id,'Host'::text AS target_type,host_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resources WHERE host_id IS NOT NULL UNION ALL SELECT 'runs_on'::text AS relation_type,'DataResource'::text AS source_type,id AS source_id,'KubernetesCluster'::text AS target_type,kubernetes_cluster_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM data_resources WHERE kubernetes_cluster_id IS NOT NULL);