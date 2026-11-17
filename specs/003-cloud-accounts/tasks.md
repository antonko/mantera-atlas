# Задачи: облачные аккаунты

Источники: [spec.md](spec.md), [plan.md](plan.md), [data-model.md](data-model.md), [контракт](contracts/rest.md).

## Phase 1: Подготовка

- [X] T001 Добавить только Zod 4 и закрепить версию в package.json/pnpm-lock.yaml; проверить .gitignore/.dockerignore

## Phase 2: Основа

- [X] T002 Определить cloud_accounts, external_bindings, audit_events и общие колонки в src/server/db/schema.ts; выпустить новые миграции src/server/db/migrations/ и SQL-представления catalog_objects/graph_edges, не менять bootstrap
- [X] T003 Общие строгие Zod-схемы в src/server/domain/cloud-account-schema.ts: name 1–200, slug до 100 и `^[a-z0-9]+(-[a-z0-9]+)*$`, tags до 20 без дублей, provider yandex-cloud/selectel/timeweb/other, lifecycle planned/active/deprecated, criticality low/medium/high/critical, http/https URL без credentials, binding по метамодели; Team отклоняется (FR-001/004/011)

## Phase 3: US1 — Каталог

Цель: независимо создать, прочитать, изменить два аккаунта одной площадки.

- [X] T004 [US1] Добавить критерии CRUD/slug/валидации/изоляции/привязок в tests/cloud-accounts.test.ts; обновить tests/migrations.test.ts под новую схему
- [X] T005 [US1] Реализовать доменный сервис src/server/domain/cloud-accounts.ts и errors.ts: CRUD агрегата, список всех аккаунтов с пагинацией, конфликт slug/binding с владельцем, транзакция и аудит (FR-001/002/004/005/006)
- [X] T006 [US1] Реализовать Server Actions и страницы src/app/infrastructure/, компоненты src/components/cloud-accounts/: все редактируемые поля, привязки, ошибки, SaveBar, защита черновика и конфликт со сравнением (FR-002/007/010)
- [X] T007 [US1] Реализовать идемпотентный seed нескольких аккаунтов через домен в src/server/seed/index.ts, обновить scripts/db-cli.ts и scripts/db-reset.ts; повторный seed не затирает ручные правки (FR-009)

## Phase 4: US2 — REST

Цель: независимо выполнить CRUD вызовами обработчиков и сверить данные домена.

- [X] T008 [US2] Проверить REST CRUD, ошибки JSON/схем/revision, If-Match и отсутствие дублей в tests/cloud-accounts-api.test.ts
- [X] T009 [US2] Создать тонкие Route Handlers src/app/api/v1/cloud-accounts/, changes/ и общий безопасный адаптер; 400/404/409/428/503, ETag, Location, запрет служебных полей (FR-003/004/007)
- [X] T010 [US2] Генерировать полное описание REST OpenAPI из Zod в src/app/api/v1/openapi/route.ts; схемы body/query/response/error, пути и revision/ETag (FR-003)

## Phase 5: US3 — История

Цель: создать, изменить, архивировать, вернуть и откатить, проверить события и атомарность.

- [X] T011 [US3] Добавить тесты параллельной записи, rollback аудита, archive/restore/revert, append-only и журнал-фильтров в tests/cloud-accounts.test.ts (FR-006/008)
- [X] T012 [US3] Добавить archive/restore/revert/history/changes в src/server/domain/cloud-accounts.ts, REST и Server Actions; seq cursor, origin/actor, snapshots/diff (FR-006/008)
- [X] T013 [US3] Показать историю, сравнение до/после, подтверждения архива и отката в src/components/cloud-accounts/ и общий журнал с фильтрами в src/app/changes/ (FR-008/010)

## Phase 6: Проверка и документация

- [X] T014 Выполнить pnpm check/build, миграции и seed дважды; обновить README.md, docs/metamodel.md и specs/003-cloud-accounts/research.md под фактическую реализацию
- [ ] T015 Проверить UI в браузере на seed по DESIGN.md (две темы, матрица размеров, клавиатура/reduced motion, loading/empty/error/success/conflict, черновик/Back); сохранить screenshots/ вне Git и текстовый specs/003-cloud-accounts/verification.md
- [ ] T016 Сверить spec/plan/tasks с фактическим кодом через converge, закрыть пробелы и выполнить git diff --check; итог записать в specs/003-cloud-accounts/verification.md

## Зависимости и стратегия

T001 → T002/T003 → T004/T005 → T006/T007; T008 → T009/T010;
T011 → T012/T013; после всех историй T014/T015 → T016.
MVP — US1 с транзакцией и аудитом; весь запрос включает все три истории.
Проверки по конституции обязательны; моков БД и UI snapshots нет.
Возможен параллельный просмотр T009/T006 после готового домена, выполнение ведётся последовательно.

## Phase 7: Convergence

Сверка фактического кода: 11 требований, 5 критериев успеха, 3 истории,
6 применимых принципов конституции. Два partial-пробела: HIGH — переход
Spotlight обходит защиту черновика; MEDIUM — runtime reduced motion не подтверждён.

- [X] T017 Перехватить переход Spotlight через общий сигнал навигации в src/components/shell/app-shell.tsx и src/components/cloud-accounts/account-editor.tsx, проверить отмену и сохранность черновика в браузере по FR-007 (partial)
- [ ] T018 Проверить формы, журнал и диалоги с prefers-reduced-motion: reduce в браузере с поддержкой эмуляции и записать результат в specs/003-cloud-accounts/verification.md по FR-010 / plan: reduced motion (partial)

Точка продолжения T018: текущий Codex In-app Browser сообщает reducedMotion=false,
не поддерживает media emulation (доступны только visibility/viewport). Системные
настройки пользователя ради проверки не менялись. Код использует общую тему
respectReducedMotion=true; runtime-проверка включённого режима не считается пройденной.


## Уточнение infrastructure от 15.11.2026

- [X] T019 Удалить повторные крошки из PageHeader; компактная шапка infrastructure без описания.
- [X] T020 Удалить поиск и фильтры из UI, домена и REST; все аккаунты с пагинацией; обновить контракт/OpenAPI и интеграционные проверки.
- [X] T021 Разделить просмотр по блокам и `/edit`, историю просмотра без отката; сохранение ведёт в просмотр, переход защищает черновик.
- [X] T022 Проверить команды и затронутые сценарии/матрицу DESIGN.md; результаты и ограничения в verification.md. Режим reduced motion остаётся в T018.

- [X] T023 Удалить кнопки «К списку», явно задать зелёный успех в уведомлениях; оставить навигацию через крошки и Drawer.
- [X] T024 Сменить общий акцент на шафрановый жёлтый, смягчить рамки с сохранением фокуса/ошибок; обновить дизайн, проверить цвета и матрицу размеров (verification.md).

## Уточнение infrastructure от 16.11.2026

- [X] T025 Убрать общую поверхность под карточками списка, сохранить отдельные карточки и адаптивную сетку.
- [X] T026 Добавить account_identifier и billing_entity в модель, миграцию, общий домен, формы, список, просмотр и подписи истории; проверить совместимость старых снимков и откат.
- [X] T027 Исправить сохранение тегов с пробелами по краям и вывод ошибок отдельных тегов; проверить регрессию на PostgreSQL и вводом с клавиатуры в браузере.
- [X] T028 Выполнить lint, typecheck, тесты, сборку и браузерную проверку; записать результат в verification.md. Ограничение reduced motion остаётся в T018.


## Уточнение владельца — удаление тегов, 17.11.2026

- [x] Удалить теги из действующих моделей, UI, поиска, фильтров, seed и MCP;
  убрать SQL-столбцы и код совместимости, проверить отказ устаревших полей.
- [x] Убрать кнопку «Серверы» из шапки инфраструктуры; правила и результаты —
  [отчёт проверки](../../docs/design/2026-11-17-without-tags.md).

Прежние выполненные задачи о тегах отражают историю реализации и заменены этим решением.

- [x] По уточнению владельца заменить цепочку миграций одной начальной схемой,
  очистить старый аудит локальной atlas_dev, сохранить объекты каталога.
