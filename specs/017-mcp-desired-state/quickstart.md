# Проверки

1. `pnpm test` на выделенной test-БД: `tests/desired-state-mcp.test.ts` и `tests/teams-hosts-mcp.test.ts` вызывают обработчик `/api/mcp`.
2. `pnpm check` и `pnpm build`.
3. `git diff --check` и ссылки в изменённых документах.

UI не меняется, поэтому браузерная проверка не нужна.
