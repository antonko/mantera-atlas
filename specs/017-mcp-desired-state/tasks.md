# Задачи: план и применение желаемого состояния через MCP

## Подготовка

- [X] T001 Вынести запись объекта в `writeObject` с savepoint и общим `transaction_id`, заменить `relationColumns` картой целей связей и экспортировать генерацию slug в `src/server/domain/catalog.ts`. Поведение `createEntity`, `updateEntity` и `operateEntity` не меняется (FR-007, FR-010).

## US1. Модель каталога

- [X] T002 [US1] Убрать `pattern` у `uuidSchema` в `src/server/domain/cloud-account-schema.ts` (FR-001).
- [X] T003 [US1] Добавить `describeCatalog` в `src/server/domain/desired-state.ts` и инструмент `describe_catalog` в `src/server/mcp/infrastructure.ts` (FR-002).
- [X] T004 [US1] Проверить длину схемы `create_service`, отсутствие `pattern`, отклонение неверного UUID и полноту описания в `tests/desired-state-mcp.test.ts` (SC-001, SC-002).

## US2. Пакетный поиск ключей

- [X] T005 [US2] Заменить `findEntityByExternalKey` на `findEntitiesByExternalKeys` в `src/server/domain/catalog.ts` и инструмент на `find_objects_by_external_keys` (FR-003).
- [X] T006 [US2] Перевести проверки поиска в `tests/teams-hosts-mcp.test.ts` и добавить проверку 40 ключей в `tests/desired-state-mcp.test.ts` (SC-003).

## US3–US4. План и применение

- [X] T007 [US3] Реализовать разбор желаемого состояния, порядок записи, перевод slug и diff в slug-форме в `src/server/domain/desired-state.ts` (FR-004–FR-007, FR-009).
- [X] T008 [US4] Реализовать применение с `plan_id`, отказами `PLAN_CHANGED` и `PLAN_HAS_ERRORS`, а также пропуском неизменённых объектов. Добавить `plan_changes` и `apply_changes` в `src/server/mcp/infrastructure.ts` (FR-008, FR-010).
- [X] T009 [US3] Проверить сценарий SHOP на slug: план без записи, применение, повтор без изменений, общий `transaction_id` и источник `mcp` в `tests/desired-state-mcp.test.ts` (SC-004).
- [X] T010 [US4] Проверить отказы: изменение другим каналом, неизвестный slug, чужой ключ, архивный объект, повтор объекта. Ни один отказ не оставляет частичной записи (SC-005).

## Завершение

- [X] T011 Обновить договор MCP в `docs/Atlas_Development_DevOps_Spec_v02.md` и `docs/metamodel.md`.
- [X] T012 Запустить `pnpm check`, `pnpm build`, `git diff --check`, сверить реализацию с требованиями и записать результат в `verification.md`.

T001 предшествует T007–T008. T002, T003 и T005 независимы. Тесты идут после соответствующей реализации. T011 и T012 завершают работу.
