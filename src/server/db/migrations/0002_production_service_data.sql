-- Для уже обновлённых каталогов берём состояние до первой правки с окружениями.
-- Сервисы, созданные после 0001, и удалённые конфигурации не затрагиваем.
CREATE TEMP TABLE legacy_service_data ON COMMIT DROP AS
SELECT s.id, s.links, first_change.before AS snapshot
FROM services s
JOIN service_environments se ON se.service_id=s.id AND se.environment='production'
LEFT JOIN LATERAL (
  SELECT before, revision FROM audit_events
  WHERE object_type='Service' AND object_id=s.id AND after ? 'environment'
  ORDER BY revision LIMIT 1
) first_change ON true
WHERE first_change.revision IS NULL OR first_change.before IS NOT NULL;
--> statement-breakpoint
UPDATE external_keys k SET environment='production'
FROM legacy_service_data old
WHERE k.object_type='Service' AND k.object_id=old.id AND k.environment IS NULL
  AND (old.snapshot IS NULL OR old.snapshot->'external_keys' @> jsonb_build_array(jsonb_build_object('key', k.key)));
--> statement-breakpoint
-- Сохраняем новые адреса и не дублируем уже перенесённые ссылки.
UPDATE service_environments se
SET environment_links=se.environment_links || (
  SELECT coalesce(jsonb_agg(link ORDER BY pos), '[]'::jsonb)
  FROM jsonb_array_elements(old.links) WITH ORDINALITY AS links(link,pos)
  WHERE NOT se.environment_links @> jsonb_build_array(link)
)
FROM legacy_service_data old
WHERE se.service_id=old.id AND se.environment='production' AND old.links <> '[]'
  AND (old.snapshot IS NULL OR old.snapshot->'links'=old.links);
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM service_environments WHERE jsonb_array_length(environment_links)>50) THEN
    RAISE EXCEPTION 'После переноса в Production у сервиса больше 50 ссылок. Сократите список перед повтором миграции.';
  END IF;
END $$;
--> statement-breakpoint
UPDATE services s SET links='[]'
FROM legacy_service_data old
WHERE s.id=old.id AND old.links <> '[]'
  AND (old.snapshot IS NULL OR old.snapshot->'links'=old.links);
