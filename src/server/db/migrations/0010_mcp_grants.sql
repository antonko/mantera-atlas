CREATE TABLE "atlas_mcp_grants" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"refresh_token_encrypted" text,
	"access_level" text,
	"rights_valid_until" timestamp with time zone NOT NULL,
	"decision_seq" bigint NOT NULL,
	CONSTRAINT "mcp_grant_access_level" CHECK ("atlas_mcp_grants"."access_level" IN ('reader','editor'))
);
--> statement-breakpoint
ALTER TABLE "atlas_mcp_grants" ADD CONSTRAINT "atlas_mcp_grants_user_id_atlas_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."atlas_users"("id") ON DELETE cascade ON UPDATE no action;