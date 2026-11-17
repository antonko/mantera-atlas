# Задачи: команды и серверы

## Phase 1: Setup

- [x] T001 Зафиксировать схемы и ограничения в src/server/domain/catalog-schema.ts: контакт/hostname до 500, cloud_scope до 2000, до 100 IP без дублей, до 50 компонентов стека с version 1–50 и уникальным slug name; общие лимиты по data-model.md (FR-001/002/005)

## Phase 2: Foundation

- [x] T002 Добавить teams, hosts и nullable FK RESTRICT в src/server/db/schema.ts, миграцию и UNION views в src/server/db/migrations/ (FR-002/004/008)
- [x] T003 Переиспользовать транзакционный CRUD, строгие схемы, binding, snapshot, revision и аудит в src/server/domain/catalog.ts и cloud-accounts.ts; архивные цели, related_object_ids и старые snapshots (FR-001/002/004/005)

## Phase 3: US1 — команды

Цель: полный цикл команды, независимо проверяемый на `/teams`.

- [x] T004 [US1] Добавить таблицу с q/tag/archive и URL-пагинацией в src/components/catalog/entity-list.tsx и src/app/teams/page.tsx (FR-003, SC-002)
- [x] T005 [US1] Адаптировать общий просмотр/редактор/историю в src/components/cloud-accounts/ и маршруты src/app/teams/; скрыть lifecycle/criticality, сохранить защиту черновика и конфликт (FR-001/007, SC-001/004)

## Phase 4: US2 — серверы и связи

Цель: цикл Host, серверные фильтры, редактируемые и обратные связи; проверка на `/hosts` и карточках целей.

- [x] T006 [US2] Добавить Host-таблицу и фильтры в src/components/catalog/entity-list.tsx, маршруты src/app/hosts/, навигацию в src/components/shell/ (FR-002/003, SC-002)
- [x] T007 [US2] Добавить поля Host и селекторы FK в общий редактор src/components/cloud-accounts/account-editor.tsx, списки связей и вычисляемое наследование в src/components/catalog/relations.tsx и доменный слой (FR-002/004/007)
- [x] T008 [US2] Расширить общий журнал и связанные события в src/components/cloud-accounts/history.tsx, changes-list.tsx и src/app/changes/page.tsx; откат только собственного агрегата (FR-005/007, SC-003)

## Phase 5: US3 — MCP

Цель: полный цикл обеих моделей через существующий endpoint и одинаковые правила обоих каналов.

- [x] T009 [US3] Зарегистрировать полный цикл Team/Host и get_object_relations в src/server/mcp/infrastructure.ts по contracts/catalog.md (FR-006, SC-001)
- [x] T010 [US3] Добавить интеграционные проверки фильтров, связей, наследования, FK, архивов, отката, конкуренции, binding между типами, аудит rollback и MCP в tests/teams-hosts.test.ts и tests/teams-hosts-mcp.test.ts; обновить существующие TRUNCATE и миграционные ожидания (FR-005/006/008, SC-001/002/003)

## Phase 6: Проверки и документация

- [x] T011 Добавить связанные повторяемые демо-данные через доменный слой в src/server/seed/index.ts (FR-008)
- [x] T012 Обновить DESIGN.md, docs/metamodel.md и документацию MCP/README; описать таблицы, поля, команды и текущие границы (FR-001–008)
- [x] T013 Выполнить pnpm check, pnpm build, миграцию без очистки primary и повторный seed, браузерную матрицу DESIGN.md и сценарии quickstart.md; записать доказательства в specs/005-teams-hosts/verification.md, показать скриншоты (FR-008, SC-004)

## Зависимости

T001 → T002 → T003; US1 → US2 → US3 → завершающие проверки. T011 после T003; T012 после UI/MCP. В US1 таблица и маршруты могут разрабатываться независимо от просмотра; в US2 таблица и компонент связей могут разрабатываться независимо после T003; в US3 подготовка MCP тестов не зависит от регистрации tools. В этом запуске код выполняется последовательно для общих файлов. MVP — команда с полным циклом; итог включает все истории.

## Результат проверок

Завершено 17.11.2026. Доказательства и ограничения среды: [verification.md](verification.md).
Штатная Turbopack-сборка запускалась, но блокируется открытие служебного порта; production через webpack и DB CLI собраны.

## Отправка в GitLab

Реализация закоммичена в локальный `main`. `git push origin main` 17.11.2026
не выполнен: Git не получил учётные данные для `https://gitlab.karousel.ru`
(`could not read Username ... Device not configured`). Продуктовых задач не осталось.
После настройки доступа точка продолжения — `git push origin main` из корня проекта;
повторная реализация и пересоздание ветки не нужны.


Уточнение владельца от 17.11.2026 (заменяет прежние указания о Team): веб-список команд без фильтров, с пагинацией и архивными метками; фильтры MCP остаются. Ввод external_bindings у Team запрещён в общем доменном слое, формы и карточка их не показывают. Старые записи и история сохраняются без перезаписи. Двухколоночная карточка команды — по DESIGN.md и актуальной spec.md.
