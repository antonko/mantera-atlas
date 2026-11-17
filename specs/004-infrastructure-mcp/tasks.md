# Tasks: MCP инфраструктуры вместо API каталога

**Input**: Design documents from `/specs/004-infrastructure-mcp/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/mcp.md, quickstart.md

**Tests**: интеграционный тест MCP обязателен конституцией и независимой проверкой US2. UI-тестов компонентов нет.

**Organization**: задачи сгруппированы по user stories, чтобы каждую можно было проверить отдельно.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно делать параллельно (другие файлы, нет зависимости от незавершённой задачи)
- **[Story]**: [US1], [US2], [US3]

## Phase 1: Setup

**Purpose**: добавить официальный MCP SDK

- [X] T001 Добавить зависимость `@modelcontextprotocol/server` 2.4.0 в `package.json` и обновить `pnpm-lock.yaml`

---

## Phase 2: Foundational

**Purpose**: снять противоречие с конституцией и запретить новый источник `api`

**⚠️ CRITICAL**: user stories не начинать, пока эта фаза не завершена

- [X] T002 [P] Поправить `.specify/memory/constitution.md` до 4.0.0: P0 — формы и MCP без каталожного REST и OpenAPI; формы, MCP, импорт и seed вызывают `src/server/domain`; секреты не попадают в ответы MCP. Внизу указать MAJOR и причину: решение владельца 15.11.2026
- [X] T003 [P] Обновить `docs/Atlas_Development_DevOps_Spec_v02.md` до версии 0.23: каналы P0 — формы и MCP; убрать REST `/api/v1` и OpenAPI из разделов 2, 4, 7.1, 8, 9, 10 и критериев 5, 10, 11. Оставить `GET /api/health` и контракт P1 `POST /ingest`. Источник нового события — `web`/`mcp`/`import`; `api` только у уже записанных событий
- [X] T004 [P] В `src/server/domain/cloud-account-schema.ts` оставить хранимые `origins` = `web`, `api`, `mcp`, `import` и добавить активные источники новой записи `web`, `mcp`, `import`. В `src/server/domain/cloud-accounts.ts` принимать в контексте записи только активные источники. `actor_label` — строка до 200 символов после trim, либо null

**Checkpoint**: документы больше не требуют REST каталога, домен не создаёт `origin = api`

---

## Phase 3: User Story 1 — Человек ведёт аккаунты через формы (Priority: P1) 🎯 MVP

**Goal**: формы CloudAccount работают как раньше, журнал не предлагает источник API

**Independent Test**: создать и изменить аккаунт только формой; в фильтре `/changes` нет `api`

- [X] T005 [P] [US1] В `src/components/cloud-accounts/changes-list.tsx` показывать в фильтре источника только `web`, `mcp`, `import` из активного перечисления `src/server/domain/cloud-account-schema.ts`. Уже сохранённое событие с `origin = api` по-прежнему показывает это значение в ленте
- [X] T006 [P] [US1] В `tests/cloud-accounts.test.ts` писать новые события с `origin = mcp`, не с `api`

**Checkpoint**: ручной сценарий формы не зависит от `/api/v1`

---

## Phase 4: User Story 2 — Агент ведёт те же аккаунты через MCP (Priority: P1)

**Goal**: `/api/mcp` выполняет контракт `contracts/mcp.md` через доменный слой

**Independent Test**: обработчик без отдельного сервера создаёт, читает, отклоняет конфликт и пишет `actor_kind = agent`

- [X] T007 [US2] Написать `tests/cloud-accounts-mcp.test.ts`: вызов обработчика `src/app/api/mcp/route.ts` на `atlas_test`. Покрыть список, создание, чтение, архив, возврат, откат, историю и журнал; `q`, `provider`, `archived` в списке отклоняются. Заголовок `x-atlas-agent` до 200 символов попадает в `actor_label`; пустой оставляет `actor_label = null` и `actor_kind = agent`; длиннее 200 символов отклоняет запись. Повтор slug и устаревшая `expected_revision` не затирают данные и возвращают ошибку инструмента с `existing` или `current`. Чтение журнала по `origin = api` не падает: значение остаётся допустимым для уже записанных событий
- [X] T008 [US2] Реализовать `src/server/mcp/infrastructure.ts`: девять инструментов контракта на существующих Zod-схемах, ошибки домена как `isError` с телом `publicError`, без импорта `next/*`
- [X] T009 [US2] Реализовать `src/app/api/mcp/route.ts`: `createMcpHandler` из `@modelcontextprotocol/server`, методы POST/GET/DELETE, имя из заголовка `x-atlas-agent`, без предметных проверок в обработчике

**Checkpoint**: агентский цикл проходит при ещё существующем `/api/v1`

---

## Phase 5: User Story 3 — Каталожный API отсутствует (Priority: P1)

**Goal**: `/api/v1` удалён, действующие инструкции описывают формы и MCP

**Independent Test**: импортов `/api/v1` нет; README и метамодель не учат писать в каталог через REST; health на месте

- [X] T010 [US3] Удалить `src/app/api/v1/` и `tests/cloud-accounts-api.test.ts`. `src/app/api/health/route.ts` не удалять
- [X] T011 [P] [US3] Обновить `README.md` и `docs/metamodel.md`: канал агента — `/api/mcp` и заголовок `x-atlas-agent`; `origin = api` только для уже записанных событий. В `specs/003-cloud-accounts/spec.md`, `quickstart.md`, `contracts/rest.md` и `verification.md` пометить, что REST снят фичей 004 и не является текущим каналом

**Checkpoint**: прежние адреса каталога отсутствуют в коде и в действующих инструкциях

---

## Phase 6: Polish

**Purpose**: сборка и ручная проверка quickstart

- [X] T012 Прогнать `pnpm check` и `pnpm build`
- [X] T013 Пройти `specs/004-infrastructure-mcp/quickstart.md`: форма, фильтр `/changes` без `api`, `GET /api/health`

---

## Dependencies & Execution Order

- Setup → Foundational → US1, US2 и US3
- US1 не зависит от US2 и US3
- US2 не зависит от US1
- US3 начинается после US2: удаление REST не должно опережать появление MCP
- T005 и T006 параллельны после T004
- В US2 сначала пишется T007, затем T008 и T009. T007 отмечена выполненной только когда тест проходит
- T010 зависит от зелёного T007, чтобы покрытие транспорта уже было на MCP
- T011 параллелен T010
- T012 после всех историй; T013 после T012, если приложение поднимается

### Parallel Example: Foundational

```text
T002 конституция
T003 ТЗ
T004 схема источников
```

### Parallel Example: User Story 3

```text
T010 удаление src/app/api/v1
T011 README, метамодель и пометки specs/003
```

## Implementation Strategy

MVP — US1: формы живы, фильтр не предлагает API. Затем US2 добавляет агентов, US3 убирает каталожный REST и выравнивает оставшиеся документы. Проверка каждой истории указана в её Checkpoint.


## Уточнение владельца — удаление тегов, 17.11.2026

- [x] Удалить теги из действующих моделей, UI, поиска, фильтров, seed и MCP;
  убрать SQL-столбцы и код совместимости, проверить отказ устаревших полей.
- [x] Убрать кнопку «Серверы» из шапки инфраструктуры; правила и результаты —
  [отчёт проверки](../../docs/design/2026-11-17-without-tags.md).

Прежние выполненные задачи о тегах отражают историю реализации и заменены этим решением.

- [x] По уточнению владельца заменить цепочку миграций одной начальной схемой,
  очистить старый аудит локальной atlas_dev, сохранить объекты каталога.
