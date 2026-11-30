# Задачи релизного цикла Atlas

## Подготовка

- [x] T001 Сверить manifest с исходной версией, документацией Release Please и действующим `.github/workflows/check.yml`.

## US2 — Проверки PR

- [x] T002 [US2] Явно сохранить события открытия, обновления и повторного открытия PR в `.github/workflows/check.yml`, перенести публикацию из push в релиз.

## US1 — Управляемый выпуск

- [x] T003 [US1] Настроить генерацию версии и changelog в `release-please-config.json` и `.release-please-manifest.json`.
- [x] T004 [US1] Настроить ручной выпуск и восстановление в `.github/workflows/release.yml`, проверить передачу SHA и версии в `.github/workflows/check.yml`.
- [x] T005 [US1] Передать проверенный образ между jobs и настроить публикацию в GHCR под версией и `latest` с защитой от отката `latest`.

## US3 — Версия в Atlas

- [x] T006 [US3] Показать версию текущей сборки в `src/app/layout.tsx` и `src/components/shell/app-shell.tsx`, описать размещение в `DESIGN.md`.

## Приёмка

- [x] T007 Обновить раздел «Релиз» в `README.md` и §§9.2–9.3 ТЗ, описать права и правила ветки.
- [x] T008 Проверить workflow, сценарии публикации, ссылки и diff.
- [x] T009 Выполнить `pnpm check`, `pnpm build`, Docker smoke и восстановление backup.
- [x] T010 Проверить подвал в браузере по матрице `DESIGN.md`.
- [ ] T011 Подтвердить сценарии GitHub и GHCR по `quickstart.md` при первом выпуске. Нужен запуск на GitHub с разрешённой публикацией.

## Зависимости и порядок

T001 → T002/T003 → T004 → T005. T006 независима от workflows.
T007–T010 проверяют реализацию. T011 зависит от размещения кода и настроек на GitHub.
Результаты локальных проверок собраны в [отчёте](verification.md).
