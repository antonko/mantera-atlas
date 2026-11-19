# Задачи: боковые редакторы Kubernetes-кластера

## Подготовка

- [X] T001 Проверить сценарии, границы и конституцию в `specs/009-kubernetes-edit-panels/spec.md` и `plan.md`.

## Основа для US1 и US2

- [X] T002 Добавить вариант редактора в правой панели со стационарной шапкой и действиями в `src/components/cloud-accounts/account-editor.tsx` и `accounts.module.css` (FR-001, FR-005).

## US1. Сведения о кластере

- [X] T003 [US1] Добавить кнопку блока обзора, состав полей, архив и совместимость старого маршрута в `src/components/cloud-accounts/account-details.tsx`, `account-editor.tsx` и `src/app/kubernetes-clusters/[slug]/edit/page.tsx` (FR-001, FR-002, FR-006, SC-001).

## US2. Связи кластера

- [X] T004 [US2] Подключить кнопку блока исходящих связей и два селектора в `src/components/catalog/relations.tsx`, `src/components/catalog/pages.tsx`, `src/components/cloud-accounts/account-details.tsx` и `account-editor.tsx` (FR-001, FR-003, SC-001).
- [X] T005 [US2] Обновлять карточку и сохранять вкладку после записи, передавая полную ревизию и комментарий по прежнему механизму в `src/components/cloud-accounts/account-editor.tsx` и `account-details.tsx` (FR-004, SC-002).

## US3. Защита черновика

- [X] T006 [US3] Согласовать закрытие, фокус, загрузку и обработку конфликтов с подтверждением в `src/components/cloud-accounts/account-editor.tsx` (FR-005, SC-003).

## Проверка

- [X] T007 [P] Согласовать правила пилота в `DESIGN.md` и `docs/Atlas_Development_DevOps_Spec_v02.md` (FR-001, FR-006).
- [X] T008 [P] Выполнить `pnpm check`, `pnpm build`, проверку ссылок и `git diff --check` (FR-004, FR-005, FR-006).
- [X] T009 Пройти браузерные сценарии и матрицу по `specs/009-kubernetes-edit-panels/quickstart.md`, сохранить текстовый отчёт `verification.md` (FR-001–FR-006, SC-001–SC-003).

T002 предшествует обеим пользовательским историям. После T003 и T004 можно проверить открытие и состав соответствующей панели. T005 и T006 завершают общий сценарий обеих панелей. Документация T007 и проверки T008 независимы после реализации. Браузерная проверка использует собранный интерфейс.
