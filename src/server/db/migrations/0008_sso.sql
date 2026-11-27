CREATE TABLE "atlas_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"access_level" text NOT NULL,
	"rights_valid_until" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decision_seq" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "session_access_level" CHECK ("atlas_sessions"."access_level" IN ('reader','editor'))
);
--> statement-breakpoint
CREATE TABLE "atlas_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"issuer" text NOT NULL,
	"subject" text NOT NULL,
	"display_name" text NOT NULL,
	CONSTRAINT "atlas_users_issuer_subject_unique" UNIQUE("issuer","subject")
);
--> statement-breakpoint
CREATE TABLE "oidc_attempts" (
	"state" text PRIMARY KEY NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "oidc_attempts_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"browser_hash" text NOT NULL,
	"nonce" text NOT NULL,
	"verifier" text NOT NULL,
	"return_path" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"session_hash" text
);
--> statement-breakpoint
ALTER TABLE "audit_events" ADD COLUMN "actor_user_id" uuid;--> statement-breakpoint
ALTER TABLE "atlas_sessions" ADD CONSTRAINT "atlas_sessions_user_id_atlas_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."atlas_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oidc_attempts" ADD CONSTRAINT "oidc_attempts_session_hash_atlas_sessions_token_hash_fk" FOREIGN KEY ("session_hash") REFERENCES "public"."atlas_sessions"("token_hash") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_user_id_atlas_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."atlas_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_user" CHECK (("audit_events"."actor_kind" = 'user') = ("audit_events"."actor_user_id" IS NOT NULL));