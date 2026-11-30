# Решения по релизному циклу

Кнопку предоставляет `workflow_dispatch`. `git-cliff` рассчитывает версию
и changelog напрямую по истории `main`. После успешного check команда
`gh release create --target` создаёт релиз и тег на проверенном SHA.
Права записи нужны только job публикации, на GitHub Release и GHCR.
[Ручной запуск GitHub Actions](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
[Создание релиза через gh](https://cli.github.com/manual/gh_release_create).

Первому публичному выпуску присвоена версия `v0.2.0`, полученная по
истории Atlas на момент настройки релизного цикла. Дальнейшие версии
считаются от тегов в истории `main`. Флаг `breaking_always_bump_major = false`
оставляет несовместимые изменения в `0.x` до первого стабильного major.
Флаг `protect_breaking_commits` учитывает также несовместимые изменения
технических типов, например `build!`. GitHub Release хранит changelog выпуска.
[Правила расчёта git-cliff](https://git-cliff.org/docs/configuration/bump/).

Штатная команда `npm version --no-git-tag-version` задаёт версию перед сборкой.
В корневом импортере pnpm lockfile версия проекта отсутствует. Тег указывает
на исходный SHA `main`; значение SemVer запечено в проверенный образ.

Сериализация ручных выпусков защищает `latest` при параллельных запусках.
Перед обновлением `latest` job сверяется с последним GitHub Release,
поэтому повтор старого запуска может восстановить версионный тег образа
без отката общего тега.
[GitHub Releases API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release).
