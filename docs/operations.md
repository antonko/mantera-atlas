# Эксплуатация Atlas

## Первый запуск в production

Подготовьте пустую базу во внешнем PostgreSQL (в Compose и CI используется PostgreSQL 18), роль приложения с правами создания схем и таблиц в этой базе и HTTPS-адрес Atlas за reverse proxy. Контейнер должен иметь сетевой доступ к PostgreSQL и OIDC-провайдеру. Сохраните параметры в защищённом файле вне репозитория, например `/etc/atlas/production.env`.

| Параметр | Значение |
| --- | --- |
| `APP_ENV` | `production` |
| `DATABASE_URL` | Строка подключения приложения с адресом БД, доступным из контейнера. Спецсимволы пароля кодируются для URL |
| `ATLAS_ORIGIN` | Внешний HTTPS origin без пути и завершающего слеша |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Точный issuer и реквизиты конфиденциального клиента |
| `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM` | Обычно `openid profile offline_access` и `groups`. Добавьте scope групп, если его требует провайдер |
| `OIDC_READER_GROUP`, `OIDC_EDITOR_GROUP` | Два разных имени групп с правом чтения и редактирования |
| `OIDC_TOKEN_ENCRYPTION_KEY` | 32 случайных байта в base64url. Сохраните ключ отдельно от БД. Его смена требует повторного входа для обновления разрешений |

Зарегистрируйте callback `<ATLAS_ORIGIN>/auth/callback`. У провайдера настройте стабильный subject, асимметричную подпись ID Token, массив групп в ID Token и UserInfo и выдачу refresh token. При двух группах действует право редактора. Сеанс ограничен восемью часами, срок подтверждения групп — пятью минутами. Reverse proxy должен сохранить внешний Host для MCP.

До первой публикации образ можно собрать из выбранного коммита. После публикации задайте `ATLAS_IMAGE` равным `ghcr.io/antonko/mantera-atlas:X.Y.Z`, подставив числовой тег выпущенной версии.

```sh
docker build --target runner -t atlas:local .
ATLAS_IMAGE=atlas:local
docker run --rm --env-file /etc/atlas/production.env "$ATLAS_IMAGE" node dist/db-cli.cjs migrate
```

После успешной миграции запустите тот же образ. Пример рассчитан на reverse proxy на хосте.

```sh
docker run -d --name atlas --restart unless-stopped --env-file /etc/atlas/production.env -p 127.0.0.1:3000:3000 "$ATLAS_IMAGE"
curl --retry 10 --retry-connrefused -fsS http://127.0.0.1:3000/api/health
```

Health выполняет `SELECT 1`. Отдельно откройте каталог через внешний адрес, проверьте вход читателем, сохранение редактором и автора в «Изменениях». При HTTP 503 от health ищите `DB_UNAVAILABLE` в `docker logs atlas`. При ошибке миграции смотрите вывод завершившейся команды (`DB_COMMAND_FAILED`).

Корпоративная проверка остаётся открытой в отчётах проекта. При приёмке снимите группу редактора и проверьте веб-доступ и MCP после истечения пятиминутного окна. [Приёмка SSO](../specs/029-add-sso/verification.md) · [Приёмка MCP](../specs/031-mcp-token-access/verification.md)

## Чат

Для стандартного адреса OpenAI задайте `ATLAS_CHAT_API_KEY`. Для совместимого поставщика укажите `ATLAS_CHAT_BASE_URL` (базовый URL API), точный `ATLAS_CHAT_MODEL` с поддержкой вызова инструментов и ключ, если он требуется. Пересоздайте контейнер с обновлённым окружением. Текст запроса и полученные для ответа данные передаются поставщику модели. Отключите запись тел запросов и заголовков авторизации для чата и исходящих вызовов в прокси и трассировке. [Настройки по умолчанию](../src/server/env.ts)

## Резервная копия и восстановление

Для внешнего PostgreSQL используйте штатные клиенты той же major-версии и
подготовленный вне Git libpq service/passfile с ограниченным доступом. Пример без
значений секретов, где `atlas_backup` и `atlas_restore` — имена локальных service:

```sh
pg_dump --dbname='service=atlas_backup' --format=custom --file=/secure/atlas.dump
pg_restore --dbname='service=atlas_restore' --exit-on-error --single-transaction --no-owner --no-privileges /secure/atlas.dump
```

Цель восстановления должна быть отдельной пустой dev/test-базой, созданной
администратором заранее. `--clean`/`--create` не используются. Один dump не сохраняет
кластерные роли; владелец и grants на целевом сервере подготавливаются отдельно.
Не выполняйте проверочное восстановление поверх пользовательских данных.

Перед первым выпуском восстановите архив в отдельную пустую базу и сравните объекты, связи и журнал с источником. Сохраните результат проверки. Команды проекта для локального стенда работают только с тестовыми базами. [Локальная проверка](development.md#база-разработки)

## Релиз

1. В GitHub откройте **Actions → Релиз Atlas → Run workflow**, выберите
   `main` и оставьте поле `tag` пустым. Release Please подготовит или
   обновит PR с версией и `CHANGELOG.md` по Conventional Commits.
2. Проверьте PR и слейте его после успешного `check`. GitHub может попросить
   одобрить запуск проверок на PR, созданном встроенным токеном.
3. Снова нажмите **Run workflow** на `main`. Появятся GitHub Release и Git-тег
   `vX.Y.Z`. Workflow соберёт образ из коммита релиза, проверит его и
   опубликует в GHCR как `X.Y.Z` и `latest`. Версия сборки видна в подвале Atlas.

Перед первым запуском включите
**Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests**.
У пакета GHCR должен быть доступ этого репозитория на запись через **Manage Actions access**.
Исходную версию задаёт [.release-please-manifest.json](../.release-please-manifest.json). Пока версия ниже 1.0, несовместимое
изменение увеличивает minor. Пустой повторный запуск без изменений не создаёт
второй релиз. Публикация образа запускается только из релизного workflow.

```sh
docker pull ghcr.io/antonko/mantera-atlas:latest
```

Для закрепления версии укажите числовой тег образа. Деплой выполняется отдельно
по порядку запуска production-образа выше.

При сбое сборки или публикации после создания GitHub Release используйте
**Re-run failed jobs**. Если исходный запуск недоступен, запустите
**Релиз Atlas** с его Git-тегом в поле `tag`. Workflow заново проверит и
опубликует образ этого релиза. `latest` обновляется только для последнего
GitHub Release и только после публикации его версионного образа.
