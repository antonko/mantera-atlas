# Модель

Таблицы и миграции не меняются. Новые структуры существуют только в запросе и ответе MCP.

- **Желаемый объект** — `{ object_type, slug?, fields }`. Поля совпадают с полями формы типа. Поля-ссылки `owner_team_id`, `organization_id`, `customer_organization_id`, `cloud_account_id`, `product_id`, `host_id` и `kubernetes_cluster_id` записываются без `_id` и содержат slug цели или `null`. В списках связей сервиса ключ цели тоже без `_id`: `repository`, `host`, `kubernetes_cluster`, `data_resource`, `external_dependency`, `depends_on_service`.
- **Изменение плана** — `{ object_type, slug, action, revision, fields }`. `revision` — текущая ревизия или `null` для нового объекта. `fields` — `{ поле: { before, after } }` в формате желаемого состояния.
- **Ошибка плана** — `{ object_type, slug, index, error }`, где `error` — тело доменной ошибки, а `index` — позиция объекта в запросе.
- **План** — `{ plan_id, summary: { create, update, unchanged, errors }, changes, errors }`.
