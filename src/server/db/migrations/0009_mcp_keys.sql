CREATE TABLE "atlas_mcp_keys" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "atlas_mcp_keys_id_unique" UNIQUE("id"),
	CONSTRAINT "atlas_mcp_keys_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "atlas_mcp_keys" ADD CONSTRAINT "atlas_mcp_keys_user_id_atlas_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."atlas_users"("id") ON DELETE cascade ON UPDATE no action;