# Задачи

## Фаза 1. Домен

- [x] T001 Добавить поля Service в `src/server/domain/catalog-schema.ts`, сохранение при пропуске в `src/server/domain/catalog.ts`, колонки в `src/server/db/schema.ts` и миграцию в `src/server/db/migrations/`.

## Фаза 2. US1 — Карточка

- [x] T002 [US1] Добавить форму, представление и подписи истории в `src/components/cloud-accounts/` после T001.

## Фаза 3. US2 — MCP

- [x] T003 [US2] Проверить запись, чтение, пропуск, очистку, аудит и отклонение URL в интеграционном тесте `tests/teams-hosts-mcp.test.ts` после T001.

## Фаза 4. Сверка

- [x] T004 Согласовать ТЗ и `docs/metamodel.md`, выполнить `pnpm check`, `pnpm build` и `git diff --check` после T002 и T003.
- [x] T005 Проверить карточку и форму по `DESIGN.md`, записать результат в `verification.md` после T002.
