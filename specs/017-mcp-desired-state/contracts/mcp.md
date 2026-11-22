# Контракт MCP

## `describe_catalog`

Вход пустой. Ответ:

```json
{
  "creation_order": ["Organization", "Team", "CloudAccount", "Product", "Host", "KubernetesCluster", "Repository", "DataResource", "ExternalDependency", "Service"],
  "desired_state": { "rules": ["…"] },
  "types": {
    "Service": {
      "fields": { "name": { "type": "string", "maxLength": 200 }, "product": { "type": ["string", "null"], "description": "slug Product" }, "…": {} },
      "required": ["name"],
      "references": { "product": "Product", "owner_team": "Team", "hosts[].host": "Host (runs_on)", "…": "…" }
    }
  }
}
```

## `find_objects_by_external_keys`

Вход: `{ "keys": ["argocd:app/shop-api", "84721"] }` — от 1 до 100 уникальных ключей.
Ответ: `{ "items": [{ "key": "…", "object": { "id", "object_type", "slug", "archived_at" } | null }] }` в порядке запроса.
Заменяет `find_object_by_external_key`.

## `plan_changes`

```json
{
  "comment": "Импорт из Argo CD",
  "objects": [
    { "object_type": "Host", "slug": "md-selectel-travel", "fields": { "name": "MD Selectel Travel" } },
    { "object_type": "Service", "slug": "shop-api", "fields": {
      "name": "SHOP API", "product": "shop",
      "hosts": [{ "host": "md-selectel-travel", "runtime": "docker" }]
    } }
  ]
}
```

Ответ — план: `plan_id`, `summary`, `changes`, `errors` ([модель](../data-model.md)). Данные не меняются.

## `apply_changes`

Вход — запрос `plan_changes` и `plan_id`. При совпадении плана и отсутствии ошибок ответ — план с `applied: true` и `objects: [{ object_type, slug, id, revision }]` для записанных объектов.
Ошибки инструмента:

- `PLAN_HAS_ERRORS` — в плане есть ошибки, `plan` содержит актуальный план.
- `PLAN_CHANGED` — каталог изменился, `plan` содержит новый план для подтверждения.

В обоих случаях ничего не записывается. Остальные ошибки запроса (`VALIDATION_ERROR`) отдаются как у прочих инструментов.
