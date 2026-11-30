# План релизного цикла Atlas

- **Ветка** — `main`
- **Дата** — 30 ноября 2026 года
- **Требования** — [спецификация](spec.md)

## Решение

Добавить ручной workflow `Релиз Atlas`. По умолчанию он выпускает GitHub
Release для слитого релизного PR или, если выпускать пока нечего, поручает
Release Please подготовить PR. Восстановление публикации по указанному
тегу проверяет, что ему соответствует существующий стабильный GitHub Release.

Переиспользовать `check.yml` через `workflow_call`. Для релиза передавать
из Release Please Git-тег и SHA, собирать и проверять именно этот коммит.
Job проверки сохраняет артефакт только для выпуска, затем job с правом
`packages: write` публикует этот же образ. Версию образа и подпись в UI
брать из `package.json`. Для релиза сверять её с тегом перед сборкой.

## Технический контекст

- GitHub Actions на Ubuntu 24.04, встроенный `GITHUB_TOKEN`, GHCR.
- Release Please Action v5.0.0 закреплён SHA. Стратегия `node` поддерживает
  `package.json` и `CHANGELOG.md`; новых зависимостей приложения нет.
- Существующие Node, pnpm, Next.js, Docker и PostgreSQL используются в
  проверках без смены версий. Для UI достаточно текстового элемента в подвале.
- Проверка охватывает `pnpm check`, `pnpm build`, Docker smoke, проверку
  workflow и браузерную матрицу из `DESIGN.md`. Удалённые критерии
  подтверждаются на GitHub по [сценарию приёмки](quickstart.md).

## Constitution Check

До и после проектирования соблюдены принципы I–IV. Доставка ограничена
одним существующим Docker-образом и не добавляет сущностей каталога,
маршрутов, секретов приложения и изменений БД.
Принцип V покрыт повторным использованием обязательного check, включая
интеграционные тесты на PostgreSQL и восстановление backup. Обязательность
статуса задаётся правилами защищённой ветки на GitHub.

## Файлы

- `.github/workflows/check.yml` и `.github/workflows/release.yml`
- `release-please-config.json` и `.release-please-manifest.json`
- `src/app-version.ts`, `src/app/layout.tsx` и `src/components/shell/app-shell.tsx`
- `README.md`, `DESIGN.md` и разделы 9.2, 9.3 ТЗ
- [Решения](research.md), [данные](data-model.md),
  [контракт](contracts/release.md), [приёмка](quickstart.md)

Дополнительные инфраструктурные сервисы для реализации не нужны.
