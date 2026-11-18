# Задачи среза

## Подготовка

- [X] T001 Проверить команды, тестовую БД и компоненты списка и формы в `package.json`, `tests/setup.ts` и `DESIGN.md`.

## Общее основание

- [X] T002 Добавить схемы объектов, по 0..1 облачному аккаунту и команде, UUID массивы без дублей, стек до 50 уникальных slug с версией 1–50 символов, облачную область до 2000 символов в `src/server/domain/catalog-schema.ts` и `src/server/domain/cloud-account-schema.ts`. FR-001–FR-005.
- [X] T003 Добавить пять таблиц, FK RESTRICT, составные PK и индексы площадок, дополняющую миграцию и представления в `src/server/db/schema.ts` и `src/server/db/migrations/`. FR-001–FR-005.
- [X] T004 Расширить чтение, запись, блокировки целей, ревизии, историю и размещение в обе стороны в `src/server/domain/catalog.ts`. Отклонять смешанное размещение, сохранять прежние архивные цели. FR-001–FR-006, SC-004.

## US1 — Внешняя система

- [X] T005 [US1] Добавить список, форму, карточку и переходы Postbox ↔ аккаунт в `src/app/external-dependencies/`, `src/components/catalog/` и `src/components/cloud-accounts/`. FR-001, FR-004, FR-005, SC-001.

## US2 — Ресурс данных

- [X] T006 [US2] Добавить список, форму, карточку и размещение ресурса и кластера в `src/app/data/`, `src/app/kubernetes-clusters/`, `src/components/catalog/` и `src/components/cloud-accounts/`. Движки postgres, mysql, clickhouse, mongodb, redis, kafka, rabbitmq, s3, opensearch, other обязательны для выбора одного значения. Для кластера management необязательно, managed или self-managed. FR-001–FR-005, SC-002.
- [X] T007 [US2] Проверить допустимые и недопустимые цели, замену и откат площадок, ответственность, историю и атомарность на PostgreSQL в `tests/teams-hosts.test.ts` и `tests/migrations.test.ts`. FR-003–FR-006, SC-004.

## US3 — MCP

- [X] T008 [US3] Зарегистрировать инструменты и проверить их через маршрут MCP в `src/server/mcp/infrastructure.ts` и `tests/teams-hosts-mcp.test.ts`. FR-006, SC-003.

## Общая проверка

- [X] T009 Дополнить seed и документацию каталога в `src/server/seed/index.ts`, `README.md` и `docs/metamodel.md`. FR-007.
- [X] T010 Выполнить проверку проекта, сборку, ручные сценарии и матрицу дизайна. Сохранить текстовый отчёт в `specs/007-data-external-dependencies/verification.md`. SC-001–SC-004.

## Зависимости и поставка

T001 → T002 → T003 → T004. US1 и US2 начинают с общего основания, маршрутами можно заниматься независимо, изменения общих компонентов согласуются. US3 зависит от доменных операций и схем. Подготовка seed и тестов может идти после T004 параллельно маршрутам; T010 следует после всех изменений. Сначала проверяется вход через ExternalDependency, затем обе схемы размещения DataResource и полный сценарий MCP.
