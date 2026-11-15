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
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"provider" text NOT NULL,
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
CREATE INDEX "audit_object" ON "audit_events" USING btree ("object_type","object_id");--> statement-breakpoint
CREATE INDEX "audit_diagram" ON "audit_events" USING btree ("diagram_id");--> statement-breakpoint
CREATE INDEX "audit_transaction" ON "audit_events" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "audit_related" ON "audit_events" USING gin ("related_object_ids");--> statement-breakpoint
CREATE INDEX "binding_owner" ON "external_bindings" USING btree ("object_type","object_id");