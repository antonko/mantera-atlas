# Задачи. Ссылки и связи в карточках каталога

[Спецификация](spec.md) · [План](plan.md) · [Контракт](contracts/card.md)

## US1. Связи по смыслу

- [X] T001 [US1] Сгруппировать оба направления и сохранить атрибуты строк в `src/components/catalog/relations.tsx` (FR-004, FR-005).
- [X] T002 [US1] Применить группы в обзорах сервиса, сервера и кластера в `src/components/cloud-accounts/account-details.tsx` после T001 (FR-005, SC-001).

## US2. Обзор продукта

- [X] T003 [US2] Переместить ссылки в основные сведения в `src/components/cloud-accounts/account-details.tsx` и `src/components/cloud-accounts/accounts.module.css` (FR-002, SC-002).
- [X] T004 [US2] Уравнять границы строк сетки в `src/components/catalog/object.module.css` (FR-003, SC-002).

## US3. Редактор ссылки

- [X] T005 [US3] Удалить переход из строки редактирования в `src/components/cloud-accounts/entity-editor-fields.tsx` (FR-001, SC-003).

## Общая проверка

- [X] T006 Зафиксировать правила в `DESIGN.md` и сверить ссылки по всем артефактам.
- [X] T007 Выполнить `pnpm check`, `pnpm build` и `git diff --check`, записать результат в `specs/020-catalog-card-relations/verification.md`.
- [X] T008 Пройти браузерные сценарии из `specs/020-catalog-card-relations/quickstart.md` и матрицу размеров и тем DESIGN.md, записать результат и показать скриншоты (SC-001–SC-003).

T001 предшествует T002. US2 и US3 проверяются независимо от US1. T006–T008 выполняются после реализации.
