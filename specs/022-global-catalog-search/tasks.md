# Задачи. Глобальный поиск по каталогу

## Подготовка

- [X] T001 Подготовить изолированную PostgreSQL и сценарии проверок из `specs/022-global-catalog-search/quickstart.md`.

## US1 — Найти объект и открыть карточку

Проверка — найти все десять типов и открыть результат через Enter.

- [X] T002 [US1] Добавить поиск по UUID и ранжирование до лимита в `src/server/domain/catalog.ts`. Покрыть длину URL и ключей в `src/server/domain/catalog-schema.ts` и обновить описание в `src/server/mcp/infrastructure.ts` (FR-001, FR-002).
- [X] T003 [US1] Проверить поиск по полям, все типы, архив, UUID, приоритет и лимит в `tests/desired-state-mcp.test.ts` на PostgreSQL (SC-001, SC-002).
- [X] T004 [US1] Подключить `loadCatalogSearch` в `src/app/catalog/actions.ts` и вывод объектов с защищённым переходом в `src/components/shell/catalog-spotlight.tsx` и `app-shell.tsx` (FR-003).

## US2 — Перейти в раздел или уточнить запрос

Проверка — открыть панель пустой, быстро сменить запрос, очистить и повторить поиск после ошибки.

- [X] T005 [US2] Подключить локальные переходы, управление панелью и состояния ожидания, ошибки и повтора без устаревшей выдачи в `src/components/shell/catalog-spotlight.tsx` (FR-004, FR-005, SC-003).
- [X] T006 [US2] Проверить маркировку, контраст и размещение длинных строк в `src/components/shell/catalog-spotlight.tsx`, `src/components/shell/shell.module.css` и `src/theme/styles.css` (FR-006).

## Приёмка

- [X] T007 [P] Согласовать `DESIGN.md`, `docs/Atlas_Development_DevOps_Spec_v02.md` и `docs/metamodel.md` с реализованным поиском.
- [X] T008 Выполнить `pnpm check`, `pnpm build` и сверку ссылок, записать результат в `specs/022-global-catalog-search/verification.md`.
- [X] T009 Проверить в Chrome все размеры, темы, клавиатуру, фокус, черновик и состояния выдачи. Дополнить `specs/022-global-catalog-search/verification.md` (SC-003, SC-004).

## Зависимости и порядок

T001 готовит проверки. T002 открывает T003 и T004. После T004 можно проверить US1. T005–T006 дополняют ту же панель. T007 можно выполнить параллельно с последней полировкой при согласованном поведении. T008 и T009 подтверждают весь результат после реализации; браузер использует production-сборку.
