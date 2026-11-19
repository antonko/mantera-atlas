# Задачи боковых редакторов объектов каталога

## Подготовка

- [X] T001 Проверить план и покрытие требований в `specs/010-catalog-edit-panels/{spec,plan,tasks}.md`.

## US1. Сведения с карточки

- [X] T002 [US1] Подключить карандаш обзора на всех карточках в `src/components/cloud-accounts/account-details.tsx`, сохранив видимый статус и передавая тип объекта (FR-001, SC-001).
- [X] T003 [US1] Перенаправить шесть маршрутов `src/app/{infrastructure,teams,hosts,repositories,data,external-dependencies}/[slug]/edit/page.tsx` к карточке, оставить полные формы по `src/app/{infrastructure,teams,hosts,repositories,kubernetes-clusters,data,external-dependencies}/new/page.tsx` и убрать режим отдельного редактирования из `src/components/catalog/pages.tsx` (FR-006, SC-004).

## US2. Исходящие связи с карточки

- [X] T004 [US2] Передать варианты целей по схеме типа из `src/components/catalog/pages.tsx` и подключить кнопку для поддерживаемых типов в `src/components/cloud-accounts/account-details.tsx` (FR-002, FR-003, SC-001).

## US3. Работа с панелью и черновиком

- [X] T005 [US3] Переиспользовать оба состава полей, текущую ревизию и существующие обработчики в `src/components/cloud-accounts/account-editor.tsx`. Убрать разметку отдельной страницы редактирования и сохранить поведение формы создания (FR-002–FR-006, SC-002, SC-003, SC-004).

## Согласование и проверка

- [X] T006 [P] Обновить правило ТЗ и дизайна в `docs/Atlas_Development_DevOps_Spec_v02.md` и `DESIGN.md` (FR-001, FR-002, FR-005, FR-006).
- [X] T007 [P] Выполнить `pnpm check`, `pnpm build`, `git diff --check` и проверку ссылок (FR-003, FR-004, FR-006).
- [X] T008 Пройти браузерную приёмку по `specs/010-catalog-edit-panels/quickstart.md` и записать результат в `specs/010-catalog-edit-panels/verification.md` (FR-001–FR-006, SC-001–SC-004).

T001 предшествует реализации. T002 и T003 переводят правку сведений на карточку. T004 добавляет варианты редактируемых связей, T005 завершает общую форму. T006 и T007 независимы после реализации. T008 выполняется на проверенной сборке.
