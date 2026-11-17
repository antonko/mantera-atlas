DROP VIEW "public"."graph_edges";
--> statement-breakpoint
ALTER TABLE "cloud_accounts" DROP CONSTRAINT "cloud_accounts_operator_team_id_teams_id_fk";
--> statement-breakpoint
ALTER TABLE "hosts" DROP CONSTRAINT "hosts_operator_team_id_teams_id_fk";
--> statement-breakpoint
ALTER TABLE "cloud_accounts" DROP COLUMN "operator_team_id";--> statement-breakpoint
ALTER TABLE "hosts" DROP COLUMN "operator_team_id";
--> statement-breakpoint
CREATE VIEW "public"."graph_edges" AS (SELECT 'owned_by'::text AS relation_type,'CloudAccount'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM cloud_accounts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE cloud_account_id IS NOT NULL);
--> statement-breakpoint
-- Удаление роли по решению владельца: сохраняем события, очищаем только удалённую роль.
UPDATE audit_events e SET
  "before" = e."before" - 'operator_team_id',
  "after" = e."after" - 'operator_team_id',
  changed_fields = array_remove(e.changed_fields, 'operator_team_id'),
  related_object_ids = ARRAY(
    SELECT DISTINCT value::uuid
    FROM (VALUES ('owner_team_id'), ('cloud_account_id')) AS columns(key)
    CROSS JOIN LATERAL (VALUES (e."before"->>key), (e."after"->>key)) AS refs(value)
    WHERE value IS NOT NULL AND (e."before"->>key) IS DISTINCT FROM (e."after"->>key)
  )
WHERE e."before" ? 'operator_team_id' OR e."after" ? 'operator_team_id';
