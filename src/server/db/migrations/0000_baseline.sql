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
	"operator_team_id" uuid,
	"provider" text NOT NULL,
	"account_identifier" text,
	"billing_entity" text,
	CONSTRAINT "cloud_accounts_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "external_bindings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"object_type" text NOT NULL,
	"object_id" uuid NOT NULL,
	"system" text NOT NULL,
	"kind" text,
	"scope" text,
	"external_id" text NOT NULL,
	"url" text,
	CONSTRAINT "external_binding_identity" UNIQUE NULLS NOT DISTINCT("system","kind","scope","external_id")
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
	"operator_team_id" uuid,
	"cloud_account_id" uuid,
	"kind" text,
	"hostname" text,
	"ip_addresses" "inet"[] DEFAULT '{}'::inet[] NOT NULL,
	"stack" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cloud_scope" text,
	CONSTRAINT "hosts_slug_unique" UNIQUE("slug")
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
	CONSTRAINT "teams_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "cloud_accounts" ADD CONSTRAINT "cloud_accounts_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cloud_accounts" ADD CONSTRAINT "cloud_accounts_operator_team_id_teams_id_fk" FOREIGN KEY ("operator_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosts" ADD CONSTRAINT "hosts_owner_team_id_teams_id_fk" FOREIGN KEY ("owner_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosts" ADD CONSTRAINT "hosts_operator_team_id_teams_id_fk" FOREIGN KEY ("operator_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosts" ADD CONSTRAINT "hosts_cloud_account_id_cloud_accounts_id_fk" FOREIGN KEY ("cloud_account_id") REFERENCES "public"."cloud_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_object" ON "audit_events" USING btree ("object_type","object_id");--> statement-breakpoint
CREATE INDEX "audit_diagram" ON "audit_events" USING btree ("diagram_id");--> statement-breakpoint
CREATE INDEX "audit_transaction" ON "audit_events" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "audit_related" ON "audit_events" USING gin ("related_object_ids");--> statement-breakpoint
CREATE INDEX "binding_owner" ON "external_bindings" USING btree ("object_type","object_id");--> statement-breakpoint
CREATE VIEW "public"."catalog_objects" AS (SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'CloudAccount'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.provider,c.account_identifier,c.billing_entity,(SELECT string_agg(b.external_id,' ') FROM external_bindings b WHERE b.object_type='CloudAccount' AND b.object_id=c.id)) AS search_text FROM cloud_accounts c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Team'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.contact,(SELECT string_agg(b.external_id,' ') FROM external_bindings b WHERE b.object_type='Team' AND b.object_id=c.id)) AS search_text FROM teams c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Host'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.hostname,array_to_string(c.ip_addresses,' '),(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e),c.cloud_scope,(SELECT string_agg(b.external_id,' ') FROM external_bindings b WHERE b.object_type='Host' AND b.object_id=c.id)) AS search_text FROM hosts c);--> statement-breakpoint
CREATE VIEW "public"."graph_edges" AS (SELECT 'owned_by'::text AS relation_type,'CloudAccount'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM cloud_accounts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'operated_by'::text AS relation_type,'CloudAccount'::text AS source_type,id AS source_id,'Team'::text AS target_type,operator_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM cloud_accounts WHERE operator_team_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'operated_by'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'Team'::text AS target_type,operator_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE operator_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE cloud_account_id IS NOT NULL);