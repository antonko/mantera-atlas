# Данные CloudAccount

> С 18.11.2026 универсальные внешние ключи заменяют прежние привязки у всех типов.
> Действующие правила описаны в [метамодели](../../docs/metamodel.md#6-внешние-ключи) и
> [контракте MCP](../004-infrastructure-mcp/contracts/mcp.md).

Источник: [метамодель](../../docs/metamodel.md), §1–4, 6, 8.

`cloud_accounts`: id UUID, slug UNIQUE (включая архив), name (1–200), description nullable,
lifecycle planned/active/deprecated (active по умолчанию), criticality nullable low/medium/high/critical,
links [{title,url}], provider — обязательная строка до 200 символов,
revision с 1, created_at/updated_at/archived_at timestamptz. Общие колонки определены один раз.
Ссылки owner_team_id отложены решением пользователя, не принимаются в DTO.

Slug до 100 символов, `^[a-z0-9]+(-[a-z0-9]+)*$`; генерируется один раз из имени,
включая транслитерацию кириллицы, при невозможности генерации требуется явный slug.

`external_bindings`: UUID, object_type/object_id, system/kind/scope/external_id/url.
System и kind по метамодели; scope Kubernetes требует cluster/namespace, Argo CD — имя инстанса.
UNIQUE NULLS NOT DISTINCT(system,kind,scope,external_id); индекс владельца.
При редактировании принадлежат агрегату, UUID существующей привязки сохраняется;
новые получают UUID на сервере. Отсутствующая в полном наборе привязка удаляется.

`audit_events`: event_id UUID, seq bigint identity, occurred_at, transaction_id,
object_type/object_id либо diagram_id (CHECK), related_object_ids, action, origin,
actor_kind/actor_label/comment, revision/reverted_to_revision, changed_fields, before/after JSONB.
Индексы по метамодели §8. Один event на операцию; actor_kind определяется origin.

Запись с expected_revision блокирует строку, проверяет ревизию, заменяет агрегат
и пишет аудит одной транзакцией. Переходы: create → update/archive;
archive → restore; revert воспроизводит данные прошлой ревизии, увеличивая текущую.
При revert архивный статус воспроизводится из снимка; новых событий не удаляют.

Все входные JSON-объекты строгие, URL http/https без credentials, поля служебных
снимков клиент не задаёт. Ограничения свободных строк и списков для безопасного
запроса фиксируются общей схемой и публикуются в OpenAPI.
