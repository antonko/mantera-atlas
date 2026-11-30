# Решения по релизному циклу

Кнопку предоставляет `workflow_dispatch`. Release Please работает штатной
парой операций `release` и `release-pr`. Раздельные шаги позволяют после
успешного выпуска сразу перейти к проверке образа. Отдельный триггер события
`release` для сборки не подходит с `GITHUB_TOKEN`, поэтому проверка и
публикация входят в тот же запуск.
[Ручной запуск GitHub Actions](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
[Release Please Action v5.0.0](https://github.com/googleapis/release-please-action/tree/v5.0.0).

Pull request, открытый или обновлённый `GITHUB_TOKEN`, требует утверждения
запуска проверок в GitHub. Обычный PR запускает их на стандартных событиях
`pull_request`. Встроенный токен сохраняет узкую область доступа.
[События от встроенного токена](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow).

Manifest хранит исходную `0.1.0`. Флаг `bump-minor-pre-major` оставляет
несовместимые изменения в `0.x` до решения о 1.0. Changelog ведётся по
истории Conventional Commits. Стратегия Node обновляет `package.json`;
в корневом импортере pnpm lockfile версия проекта отсутствует.
[Manifest Release Please](https://github.com/googleapis/release-please/blob/v17.6.0/docs/manifest-releaser.md).

Сериализация ручных выпусков защищает `latest` при параллельных запусках.
Перед обновлением `latest` job сверяется с последним GitHub Release,
поэтому повтор старого запуска может восстановить версионный тег образа
без отката общего тега.
[GitHub Releases API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release).
