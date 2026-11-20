# План 015. Каталог продуктов и сервисов

[Спецификация](spec.md) · 20.11.2026 · `main`

## Контекст

Atlas на Next.js 16.4.6, React 19.3, Mantine 9.8, Zod 4, Drizzle/PostgreSQL 18 и MCP 2.4.
Команды сверены с `package.json` и Docker Compose: `pnpm db:generate`,
`pnpm check`, `pnpm build`. Для браузера используется выделенная локальная `atlas_test`.

## Архитектура и структура

- `src/server/db/schema.ts`, `src/server/db/migrations/` — две таблицы
  сущностей, шесть таблиц связей, расширение `catalog_objects` и `graph_edges`.
- `src/server/domain/catalog-schema.ts`, `catalog.ts` — схемы, чтение,
  сохранение в транзакции, проверка целей и ревизии, наследование и история.
- `src/server/mcp/infrastructure.ts` — регистрация типов в существующем наборе инструментов.
- `src/app/products/`, `src/app/services/`, `src/components/catalog/`,
  `src/components/cloud-accounts/` — общие списки, карточки, панели и редактор связей.
- `src/server/seed/index.ts`, `tests/` — демонстрационный сценарий и проверки PostgreSQL/MCP.

## Проверка конституции

| Принцип | Решение |
|---|---|
| I. Границы | Каталог и MCP в существующем Next.js. Схемы и impact остаются отдельными этапами. |
| II. Каноническая модель | Связи в таблицах источника, наследование при чтении, дубли ограничены ключами. |
| III. Единый слой | Формы, MCP и seed используют одну запись и общие Zod-схемы. |
| IV. Атомарность | Текущая ревизия проверяется под блокировкой. Связи и аудит пишутся в той же транзакции. |
| V. Проверка | Интеграционные тесты на PostgreSQL и браузерная матрица по DESIGN.md. |

Проверка пройдена до и после проектирования. Новых зависимостей и исключений нет.

## Артефакты

[Решения](research.md) · [Модель](data-model.md) · [Контракт](contracts/catalog.md) · [Приёмка](quickstart.md).
