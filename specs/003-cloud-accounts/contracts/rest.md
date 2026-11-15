# REST и интерфейс

**Снят фичей 004.** Этот файл — история удалённого каталожного REST, не текущий канал. Действующий контракт агента — [MCP CloudAccount](../../004-infrastructure-mcp/contracts/mcp.md).

Префикс `/api/v1`, JSON, открытый режим P0. Пути используют UUID, UI — slug.

| Метод и путь | Поведение |
|---|---|
| GET /cloud-accounts | `{items,total,page,page_size}`; все аккаунты, включая архивные; page≥1, page_size=1..100 (20) |
| POST /cloud-accounts | Поля аккаунта, необязательный slug; 201, ETag, Location |
| GET /cloud-accounts/{id} | Полный агрегат с external_bindings; 200 и ETag `"revision"` |
| PUT /cloud-accounts/{id} | Полная замена редактируемых полей, expected_revision; 200 и новый ETag |
| POST /cloud-accounts/{id}/{archive,restore} | expected_revision, необязательный comment |
| POST /cloud-accounts/{id}/revert | expected_revision, target_revision, необязательный comment |
| GET /cloud-accounts/{id}/history | `{items,next_cursor}`; limit 1..100 (20), cursor (seq), обратный порядок |
| GET /changes | Та же пагинация; object_id, object_type=CloudAccount, action, origin, actor_label, from, to |
| GET /openapi | OpenAPI 3.1, схемы запросов и ответов из Zod |

PUT и POST операций требуют expected_revision в JSON либо сильный If-Match `"N"`;
если указаны оба — они должны совпадать. Без ревизии 428, несовпадение 409.
Ошибки: `{error:{code,message,issues?,current?,existing?}}`; 400 невалидный JSON/данные,
404 объект/версия отсутствует, 409 slug/binding/revision conflict, 503 БД недоступна.
Сырые SQL-ошибки и значения входного запроса не логируются и не возвращаются.
DELETE отсутствует; архив не удаляет строки.

API не принимает origin/actor_kind/служебные поля. Origin назначает адаптер:
web для Server Actions, api для REST, import/seed для seed. Подпись и comment
не подтверждают личность. Конкретные ограничения полей публикуются генератором схем.

UI: `/infrastructure` — список аккаунтов; `/infrastructure/new` — форма;
`/infrastructure/{slug}` — просмотр по блокам и история без отката;
`/infrastructure/{slug}/edit` — редактор, архив, возврат и откат.
После создания/сохранения — просмотр по актуальному slug; ошибка оставляет черновик.
`/changes` — общий журнал, пока только CloudAccount; его фильтры сохраняются.

Несовместимое изменение 15.11.2026 (OpenAPI info.version 2.0.0): q/provider/archived
удалены из запроса списка и дают 400 как неизвестные поля. Клиентам нужно убрать их.
Ответ списка и ограничения page/page_size сохранены; список включает архивные.
