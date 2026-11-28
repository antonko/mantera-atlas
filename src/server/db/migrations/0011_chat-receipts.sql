CREATE TABLE "chat_receipts" (
	"session_hash" text NOT NULL,
	"request_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"state" text NOT NULL,
	"code" text,
	"transaction_id" uuid,
	"objects" jsonb,
	"conflicts" jsonb,
	CONSTRAINT "chat_receipt_once" UNIQUE("session_hash","request_id")
);
--> statement-breakpoint
ALTER TABLE "chat_receipts" ADD CONSTRAINT "chat_receipts_session_hash_atlas_sessions_token_hash_fk" FOREIGN KEY ("session_hash") REFERENCES "public"."atlas_sessions"("token_hash") ON DELETE cascade ON UPDATE no action;