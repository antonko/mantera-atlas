CREATE TABLE "external_keys" (
	"key" text PRIMARY KEY NOT NULL,
	"object_type" text NOT NULL,
	"object_id" uuid NOT NULL,
	"url" text
);
--> statement-breakpoint
DROP VIEW "public"."catalog_objects";--> statement-breakpoint
-- Сохраняем внешний идентификатор и URL без предположений об имени инстанса.
INSERT INTO external_keys (key, object_type, object_id, url)
SELECT CASE WHEN octet_length(legacy_key) <= 2400 THEN legacy_key
            ELSE 'legacy:sha256/' || encode(sha256(convert_to(legacy_key, 'UTF8')), 'hex')
       END, object_type, object_id, url
FROM (
  SELECT 'legacy:[' || to_json(system)::text || ',' ||
         coalesce(to_json(kind)::text, 'null') || ',' ||
         coalesce(to_json(scope)::text, 'null') || ',' ||
         to_json(external_id)::text || ']' AS legacy_key, object_type, object_id, url
  FROM external_bindings
) AS legacy;
--> statement-breakpoint
DROP TABLE "external_bindings";--> statement-breakpoint
CREATE INDEX "external_key_owner" ON "external_keys" USING btree ("object_type","object_id");--> statement-breakpoint
CREATE VIEW "public"."catalog_objects" AS (SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'CloudAccount'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.provider,c.account_identifier,c.billing_entity,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='CloudAccount' AND b.object_id=c.id)) AS search_text FROM cloud_accounts c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Team'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.contact,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Team' AND b.object_id=c.id)) AS search_text FROM teams c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Host'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,c.hostname,array_to_string(c.ip_addresses,' '),(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e),c.cloud_scope,(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='Host' AND b.object_id=c.id)) AS search_text FROM hosts c);
