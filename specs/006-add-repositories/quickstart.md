# Проверка

1. На выделенной базе dev применить `pnpm db:migrate` и `pnpm db:seed`.
   Запустить `pnpm dev`, открыть `/repositories`.
2. Создать запись с URL `https://EXAMPLE.org/Team/Repo.git/` и внешним ключом.
   Проверить сохранённый URL `https://example.org/Team/Repo`, поиск по нему,
   повторное создание, переход к исходникам, смену версии, архив и историю.
3. Выполнить аналогичные операции через [MCP](contracts/mcp.md).
4. Запустить `pnpm check` с выделенной `TEST_DATABASE_URL` и `pnpm build`.
   Проверить список, карточку и редактор по [матрице](../../DESIGN.md#8-порядок-работы-и-приёмка).
