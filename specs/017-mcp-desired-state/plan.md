# План: план и применение желаемого состояния через MCP

**Ветка** — `main` · **Дата** — 22 ноября 2026 года · [Спецификация](spec.md)

## Решение

- UUID в JSON Schema: `uuidSchema` получает метаданные `{ pattern: undefined }`. Zod перестаёт выводить `pattern`, производные схемы (`nullable`, `toLowerCase`, `optional`) наследуют это. Проверка значения остаётся прежней.
- `describe_catalog` строится из тех же Zod-схем полей: `z.toJSONSchema` по типу, поля связей переименованы в формат желаемого состояния. Отдельного описания вручную нет.
- `find_objects_by_external_keys` выполняет один SQL-запрос `key = ANY($1)` и заменяет `find_object_by_external_key`.
- Запись объекта вынесена из `writeAccount` в `writeObject(client, …, transactionId)`. Функция работает внутри savepoint вызывающей транзакции и разбирает нарушения уникальности после отката к savepoint. `writeAccount` оборачивает её в собственную транзакцию, поэтому поведение форм и CRUD через MCP не меняется.
- Новый модуль `src/server/domain/desired-state.ts` выполняет `plan_changes` и `apply_changes` одним кодом. В транзакции он упорядочивает объекты, переводит slug в UUID через таблицы типов и записывает каждый объект через `writeObject` в своём savepoint. Ошибка объекта откатывается к savepoint, а план продолжает проверять остальные объекты. Обновление без изменений откатывается и получает действие `unchanged`. План всегда завершается `ROLLBACK`. Применение делает `COMMIT`, только если ошибок нет и `plan_id` совпал.
- Diff строится из снимков до и после записи в slug-форме, списки связей сортируются по slug. `plan_id` — SHA-256 от изменений и ошибок без UUID новых объектов, поэтому повторный план стабилен.

## Технический контекст

TypeScript, Next.js 16 (маршрут `/api/mcp` не меняется), `@modelcontextprotocol/server` 2.4, Zod 4, PostgreSQL 18 через `pg`, Vitest. Новых зависимостей, таблиц и миграций нет. Лимиты: до 200 объектов в желаемом состоянии и до 100 ключей в поиске.

## Проверка конституции

- I. Расширяется только MCP — канал записи P0. Новой инфраструктуры нет.
- II. Объекты сопоставляются по slug, UUID сохраняются, дубли по slug, ключам и URL отклоняются.
- III. План и применение вызывают общую доменную запись с теми же схемами, проверками связей, ревизий и аудитом. Адаптер MCP остаётся тонким.
- IV. Каждый объект и его событие пишутся в общей транзакции применения. Revision check сохраняется, история остаётся append-only, план ничего не записывает.
- V. Критерии проверяются интеграционно через обработчик MCP на реальном PostgreSQL.

Повторная проверка после проектирования прошла по этим же пунктам.

## Структура

- `src/server/domain/cloud-account-schema.ts` — `uuidSchema` и тип тела ошибки с планом.
- `src/server/domain/catalog.ts` — `writeObject`, цели связей, пакетный поиск ключей, экспорт генерации slug и чтения объекта.
- `src/server/domain/desired-state.ts` — описание каталога, план и применение.
- `src/server/mcp/infrastructure.ts` — инструменты `describe_catalog`, `find_objects_by_external_keys`, `plan_changes` и `apply_changes`.
- `tests/desired-state-mcp.test.ts` и `tests/teams-hosts-mcp.test.ts` — критерии SC-001…SC-005.
- `docs/Atlas_Development_DevOps_Spec_v02.md`, `docs/metamodel.md` — договор MCP.

[Исследование](research.md) · [Модель](data-model.md) · [Контракт](contracts/mcp.md) · [Проверки](quickstart.md)
