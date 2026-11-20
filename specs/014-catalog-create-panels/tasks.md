# Задачи: создание объектов в боковой панели

[Спецификация](spec.md) · [План](plan.md) · [Контракт](contracts/creation-panel.md)

## Подготовка

- [X] T001 Согласовать новое взаимодействие в `DESIGN.md`, `docs/Atlas_Development_DevOps_Spec_v02.md` и `specs/010-catalog-edit-panels/spec.md` (FR-001, FR-003, FR-005).

## Общий редактор

- [X] T002 Убрать режим отдельной страницы из `src/components/cloud-accounts/account-editor.tsx` и переиспользовать загрузку связей и защиту черновика (FR-001, FR-002, FR-004).

## US1. Создание из списка

Независимая проверка — открыть панель из каждого списка и прежнего адреса.

- [X] T003 [US1] Подключить общую кнопку и совместимые URL в `src/components/catalog/create-entity-button.tsx`, `src/components/catalog/entity-create-page.tsx`, `src/components/catalog/pages.tsx` и `src/app/infrastructure/page.tsx` (FR-001–FR-003, SC-001, SC-002).

## US2. Исправление ошибок

Независимая проверка — сравнить координаты обычных и повторяемых полей до и после ошибки.

- [X] T004 [US2] Выровнять обычные и повторяемые строки в `src/components/cloud-accounts/accounts.module.css` и `src/components/cloud-accounts/entity-editor-fields.tsx`; проверить фокус и связь с ошибкой в `src/components/cloud-accounts/account-editor.tsx` (FR-004, FR-005, SC-003).

## Проверка

- [X] T005 Провести браузерные проверки и записать результат в `specs/014-catalog-create-panels/verification.md` (SC-001–SC-003).
- [X] T006 Выполнить проверки проекта по `package.json` и зафиксировать результат в `specs/014-catalog-create-panels/verification.md`.

T001 и T002 предшествуют подключению списков. T003 и T004 проверяются
независимо по своим сценариям после подключения общей формы. Браузерную
проверку и команды проекта можно выполнять независимо при раздельных
выходных каталогах Next.js, затем свести результаты в отчёт.
