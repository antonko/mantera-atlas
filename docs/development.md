# Разработка Atlas

Подготовьте hosts и окружение по [быстрому запуску](../README.md#быстрый-запуск). Для запуска на хосте используйте Node из [.node-version](../.node-version) и pnpm из поля `packageManager` в [package.json](../package.json).

```sh
docker compose up -d --wait db oidc
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm dev
```

Оба режима используют один `.env`. Не запускайте их одновременно на порту 3000.
Чтобы перейти на хост, выполните `docker compose stop app`. При изменении исходников
страница обновляется автоматически. После изменения `package.json`, lockfile
или корневых конфигов выполните `docker compose restart app`: одиночные файлы
монтируются при старте, а зависимости синхронизируются заново. При изменении
Dockerfile/наборов mounts пересоберите app. В контейнере доступны `docker compose exec app pnpm check` и
`docker compose exec app pnpm db:seed`; локальные reset/backup/restore запускаются
на хосте с доступом к Docker, не внутри app.

## База разработки

При первом старте **пустого** volume init создаёт `atlas_dev`/`atlas_app` и
`atlas_test`/`atlas_test_owner`. Роли не имеют superuser/createdb/createrole;
тестовая роль не может подключиться к dev. Администратор используется только
локальным init и явно вызванными служебными командами.

Init не повторяется на существующем volume. Изменение пароля в `.env` не меняет
пароль существующей роли: при необходимости администратор отдельно меняет пароль
роли через psql и синхронизирует URL. Для volume, созданного другим окружением,
сначала проверьте существование баз и роли; не запускайте init повторно вслепую
и не удаляйте volume ради исправления конфигурации.

| Команда | Назначение |
| --- | --- |
| `pnpm db:generate` | Генерация миграций из канонической Drizzle-схемы |
| `pnpm db:migrate` | Применение версий к DATABASE_URL, повторный запуск безопасен |
| `pnpm db:seed` | Демонстрационный граф SHOP через доменный слой. Существующие slug пропускаются |
| `APP_ENV=test RESET_DATABASE=atlas_test pnpm db:reset` | Пересоздание только выделенной локальной atlas_test, миграции и seed |
| `pnpm db:backup -- /tmp/atlas-test.dump` | Custom backup локальной atlas_test, без перезаписи существующего файла |
| `pnpm db:restore -- /tmp/atlas-test.dump` | Restore только в заранее созданную пустую локальную atlas_restore |

После начальной миграции `0000_baseline.sql` применяется `0001_service_environments.sql`.
Обновление с 0000 сохраняет каталог, события и позиции схем. Существующие сервисы
получают конфигурацию production. Drizzle учитывает
применённые версии в `drizzle.__drizzle_migrations`. Повторный запуск безопасен.
Миграции перед стартом запускает один процесс. В production — отдельная команда.

Если dev-БД создана цепочкой до 0000_baseline, подключите новую пустую базу. Для локального
Compose можно использовать отдельный проект с новым томом и свободными портами.
Сохраните прежний том для доступа к данным. Ценные записи при необходимости
переносятся отдельной операцией по действующей модели.

Тесты требуют отдельный TEST_DATABASE_URL; fallback на DATABASE_URL отсутствует.
Перед DDL guard проверяет назначение, фактические базу/роль и отдельность от primary.
При недоступной primary очистка запрещается. Reset дополнительно сверяет реальный
Compose cluster с тестовым подключением и требует явного подтверждения. Основную
`atlas_dev`, внешний сервер и production команда reset не сбрасывает. Не запускайте
reset одновременно с тестами; не используйте `docker compose down -v` для проверки.
Если выбран отдельный Compose project, задавайте одинаковый COMPOSE_PROJECT_NAME
во всех командах, включая pnpm db:reset/backup/restore.

Для проверки восстановления сначала создайте **новую** пустую выделенную базу:

```sh
docker compose exec -T db psql -U atlas_admin -d postgres -v ON_ERROR_STOP=1 -c 'CREATE DATABASE atlas_restore OWNER atlas_test_owner'
docker compose exec -T db psql -U atlas_admin -d postgres -v ON_ERROR_STOP=1 -c 'REVOKE CONNECT ON DATABASE atlas_restore FROM PUBLIC'
docker compose exec -T db psql -U atlas_admin -d postgres -v ON_ERROR_STOP=1 -c 'GRANT CONNECT ON DATABASE atlas_restore TO atlas_test_owner'
pnpm db:backup -- /tmp/atlas-test.dump
pnpm db:restore -- /tmp/atlas-test.dump
```

Сверьте все контрольные записи источника и восстановленной базы. Повторный restore
в непустую базу отклоняется. `pg_dump`/`pg_restore` берутся из db-контейнера той же
major-версии, что сервер. Архивы хранятся вне Git и не публикуются как CI artifacts.
После проверки допускается удалить только созданные ею временные таблицы/базу
`atlas_restore` и её архив; исходную базу и volumes сохраняйте.

## Проверки

```sh
pnpm check
pnpm build
pnpm start
```

`check` выполняет Biome CI → Next typegen и tsc → последовательные интеграционные
тесты Vitest на реальном PostgreSQL. `pnpm lint`, `pnpm typecheck`, `pnpm test`
доступны отдельно. Ошибки блокируют проверку, предупреждения — нет. Тесты не
зависят от seed. `test` сам собирает инфраструктурный CLI, поэтому работает без
старого dist. UI проверяется в браузере, обязательных snapshots и coverage gates нет.

`build` не требует переменных БД или подключения, создаёт Next standalone и JS CLI.
`start` копирует static assets к standalone server, загружает локальный `.env` и
запускает собранный сервер; не применяет миграции.

UI проверяется по [матрице дизайна](../DESIGN.md). [Workflow CI](../.github/workflows/check.yml) дополнительно проверяет восстановление и запуск финального образа.


## Где менять код

| Задача | Начните здесь |
| --- | --- |
| Изменить поле или допустимую связь | [Доменные схемы](../src/server/domain/catalog-schema.ts), [общие поля](../src/server/domain/hosting-schema.ts), [метамодель](metamodel.md) |
| Изменить запись и аудит объекта | [Каталог](../src/server/domain/catalog.ts), [операции MCP и чата](../src/server/domain/catalog-operations.ts) |
| Добавить колонку или SQL-представление | [Схема PostgreSQL](../src/server/db/schema.ts) и [миграции](../src/server/db/migrations) |
| Изменить пакетное наполнение | [Желаемое состояние, сопоставление ссылок и порядок создания](../src/server/domain/desired-state.ts) |
| Изменить форму или экран | [Компоненты](../src/components), [маршруты и Server Actions](../src/app), [правила интерфейса](../DESIGN.md) |

Ограничения и порядок проверки изменений собраны в [AGENTS.md](../AGENTS.md). Сценарии приёмки отдельных функций находятся в [specs/](../specs). Датированные отчёты в [docs/design/](design) описывают состояние интерфейса в день проверки.
