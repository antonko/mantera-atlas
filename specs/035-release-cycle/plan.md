# План релизного цикла Atlas

- **Ветка** — `main`
- **Дата** — 30 ноября 2026 года
- **Требования** — [спецификация](spec.md)

## Решение

Ручной workflow `Релиз Atlas` рассчитывает версию и changelog через
`git-cliff`. Передать тег и SHA выбранного коммита `main` в
`check.yml` через `workflow_call`. Перед сборкой установить версию
из тега в `package.json` в рабочей копии runner. Код подвала и OCI-метка
получают её из `package.json`.

После проверок job публикации создаёт GitHub Release с changelog и Git-тег
этого SHA через `gh release create`, затем публикует проверенный образ.
Для восстановления по тегу проверить опубликованный стабильный GitHub Release
и заново выполнить check и публикацию его образа.

## Технический контекст

- GitHub Actions на Ubuntu 24.04, встроенный `GITHUB_TOKEN`, GHCR.
- `git-cliff` 2.14.2 устанавливается в runner через `taiki-e/install-action`
  v2.90.11, закреплённый SHA. Семантика версий и changelog задаются
  `cliff.toml`. Для GitHub Release используется `gh` из runner.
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
- `cliff.toml`
- `src/app-version.ts`, `src/app/layout.tsx` и `src/components/shell/app-shell.tsx`
- `README.md`, `DESIGN.md` и разделы 9.2, 9.3 ТЗ
- [Решения](research.md), [данные](data-model.md),
  [контракт](contracts/release.md), [приёмка](quickstart.md)

Дополнительные инфраструктурные сервисы для реализации не нужны.
