# План: облачные аккаунты

**Ветка**: `main` · **Дата**: 2026-11-15 · **Спецификация**: [spec.md](spec.md)

## Summary

Один вертикальный срез CloudAccount: PostgreSQL, общий доменный слой, REST,
Server Actions, Mantine-формы и история. Team отложена пользователем.
Вычисляемые связи с ещё не реализованными ресурсами не подменяются копиями.

## Technical Context

- TypeScript 7, Node 26.13.1, Next.js 16.4.6, React 19.3.1.
- Mantine 9.8.1, Drizzle 0.45.4, pg 8.23.1; добавить Zod 4, точную версию закрепить lockfile.
- PostgreSQL 18, новая версионная миграция без изменения bootstrap.
- Vitest 5.1.0, реальная atlas_test; ручной браузер по DESIGN.md.
- Один Next.js-проект, Linux Docker и современные браузеры.
- Объём: десятки аккаунтов, страницы по 20 (максимум 100); без дополнительной инфраструктуры.
- Целевой основной сценарий: создание и изменение без потери полей и конкурентных правок.

## Constitution Check

До и после проектирования: PASS.

1. Только CloudAccount P0, без Discovery, auth и дополнительных ресурсных моделей.
2. Канон — таблица cloud_accounts и Zod-схемы; Team отложена явно, целевая метамодель сохранена.
3. Формы, REST и seed вызывают один доменный сервис без next/*; типы и схемы OpenAPI выводятся из Zod.
4. Транзакция объединяет аккаунт, ExternalBinding и audit; optimistic locking и append-only история.
5. Проверки критериев на реальном PostgreSQL, транспортные проверки, UI вручную на seed.
6. Миграции без удаления данных; тестовая очистка только после assertTestDatabase.

## Project Structure

- `src/server/domain/cloud-account-schema.ts`: browser-safe общие схемы и константы.
- `src/server/domain/cloud-accounts.ts`: чтение, запись, архив, возврат, откат и журнал.
- `src/server/domain/errors.ts`: безопасные предметные ошибки.
- `src/server/db/schema.ts`, `migrations/`: CloudAccount, ExternalBinding, AuditEvent и SQL-представления catalog_objects/graph_edges.
- `src/app/api/v1/cloud-accounts/`, `changes/`, `openapi/`: тонкие REST-адаптеры.
- `src/app/infrastructure/`: список всех аккаунтов без поиска/фильтров, создание, просмотр по slug и редактор `/edit`, Server Actions.
- `src/components/cloud-accounts/`: Mantine список, просмотр по блокам, форма и журнал.
- `src/app/changes/`: общий журнал.
- `src/server/seed/index.ts`, `scripts/db-cli.ts`: идемпотентный seed.
- `tests/cloud-accounts.test.ts`, `tests/cloud-accounts-api.test.ts`: критерии и транспорт.
- `specs/003-cloud-accounts/`: research, data-model, contracts, quickstart, tasks, verification.

## Реализация и проверки

Сначала Zod и миграция, затем домен и интеграционные тесты; REST и OpenAPI;
после них формы и журнал, seed и браузер. Миграционные bootstrap-тесты обновить
под наличие предметной схемы, сохранив проверку отката DDL.
Запускать `pnpm check`, `pnpm build`, миграции дважды и seed дважды.
Проверить матрицу двух тем, ширины 1440/1366/768/390/320 и низкое окно 844×390,
состояния empty/error/loading/success/conflict, клавиатуру и reduced motion.
Обычные ссылки и закрытие вкладки защищены; Back документировать и проверить явно.

## Сложность

Дополнительные слои репозиториев и фабрики типов не нужны. Единственная новая
зависимость — обязательный Zod. Подробности контрактов — [contracts/rest.md](contracts/rest.md).


Уточнение от 15.11.2026: `listQuerySchema` принимает только page/page_size; доменный
список без WHERE возвращает активные и архивные аккаунты. OpenAPI генерируется из
той же схемы (версия API 2.0.0 из-за удаления параметров). БД и миграции не меняются.
Общий PageHeader без повторных крошек, описание необязательное, имя объекта сохраняет регистр.
История переиспользуется с необязательным onRevert; просмотр не предоставляет запись.

Уточнение палитры и действий от 15.11.2026: основное действие жёлтое, успех зелёный
независимо от primaryColor; рамки мягче с отдельным фокусом/ошибкой. Все значения
централизованы в src/theme и DESIGN.md, кнопки возврата к списку заменены крошками.
