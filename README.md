# Atlas

Self-hosted каталог production-архитектуры: продуктов разработки, сервисов,
репозиториев и инфраструктуры. Показывает, где работают сервисы, от чего зависят, кто за них отвечает
и что затронет отказ. Схемы и история изменений строятся вокруг единого каталога.

В первой версии запланированы ручной ввод через формы, чтение и запись через
MCP, схемы объектов с сохранением раскладки и анализ влияния отказов.
Автоматическое обнаружение инфраструктуры — следующий этап.

Планируемый стек: Next.js, TypeScript, Mantine, PostgreSQL, Drizzle,
Zod, React Flow и ELK. Развёртывание — Docker во внутренней сети/VPN;
первая версия работает без аккаунтов и ролей.

**Статус** — в интерфейсе и MCP доступны все десять типов каталога, включая
[продукты и сервисы](specs/015-product-service-catalog/spec.md). Карточки
показывают связи в обе стороны, `/changes` — общий журнал. `db:seed` создаёт
демонстрационный SHOP с сервисами и инфраструктурой, сохраняя ручные правки.

- [Техническое задание](docs/Atlas_Development_DevOps_Spec_v02.md)
- [Метамодель](docs/metamodel.md)
- [Правила дизайна](DESIGN.md)
- [Разбор визуального источника e-coupon-next](docs/design/e-coupon-reference.md)
- [Конституция проекта](.specify/memory/constitution.md)
- [Инструкции для агентов](AGENTS.md)

## Быстрый запуск

Нужны Docker с Compose v2. Для работы на хосте также Node **26.13.1** и pnpm
**12.21.0**; версия Node записана в `.node-version`. Установить pnpm можно через
`npm install -g pnpm@12.21.0`. Глобальную установку Node проект не меняет. Если npm на Linux пропустил optional
native-пакет pnpm и launcher не запускается, установите официальный пакет той же
версии для текущей архитектуры и выполните его штатный install-script:

```sh
npm install --prefix "$(npm root -g)/pnpm" --ignore-scripts --no-audit --no-fund "@pnpm/exe.linux-$(node -p 'process.arch')@12.21.0"
node "$(npm root -g)/pnpm/install.js"
```

```sh
cp .env.example .env
```

Заполните три пустых поля паролей разными значениями и соответствующие пароли в
`DATABASE_URL`/`TEST_DATABASE_URL`. Спецсимволы в URL кодируются percent-encoding.
В примере нет рабочих секретов; `.env` не коммитится. Не задавайте DB_HOST_OVERRIDE
на хосте — Compose сам меняет hostname на `db`, сохраняя остальные параметры URL.

```sh
docker compose up --build
```

Откройте [Atlas](http://localhost:3000) и [готовность БД](http://localhost:3000/api/health).
При старте app ожидает db, синхронизирует зависимости с lockfile, применяет миграции,
запускает hot reload. Ошибка миграции прекращает запуск. Порты 3000/5432 локально
доступны только через loopback. Исходники монтируются отдельно от `.env`: контейнер
приложения не получает админские пароли. PostgreSQL хранит данные в именованном
volume; перезапуск их не удаляет.

На хосте с контейнерной БД:

```sh
docker compose up -d db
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

## База и безопасные команды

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

Первая установка использует одну начальную миграцию `0000_baseline.sql` со всеми
десятью типами, связями, аудитом и представлениями каталога. Drizzle учитывает
применённые версии в `drizzle.__drizzle_migrations`. Повторный запуск безопасен.
Миграции перед стартом запускает один процесс. В production — отдельная команда.

Если dev-БД создана прежней цепочкой, подключите новую пустую базу. Для локального
Compose можно использовать отдельный проект с новым томом и свободными портами.
Сохраните прежний том для доступа к данным. Ценные записи при необходимости
переносятся отдельно, включая приведение нужных событий к текущей модели аудита.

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

## Проверки и сборка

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
запускает собранный сервер; не применяет миграции. В production поставка — Docker:

```sh
docker build --target runner -t atlas:bootstrap .
```

Перед запуском отдельно выполнить `node dist/db-cli.cjs migrate` из того же образа,
передав DATABASE_URL и APP_ENV=production через окружение/защищённый env-файл. Затем
запустить образ с командой по умолчанию `node server.js`, внешней PostgreSQL и
пробросом порта 3000. В runner нет pnpm/TypeScript/drizzle-kit/dev-зависимостей,
процесс непривилегированный. Admin/test credentials production-приложению не нужны.
Не передавайте dev `.env` целиком. HOSTNAME=0.0.0.0 и PORT=3000 заданы в образе.

GitHub Actions выполняет тот же check, build и smoke runner/backup на одноразовых
базах. Образ не публикуется, deploy не запускается. Защита ветки и обязательность
статуса на удалённом хостинге настраиваются владельцем отдельно.

## Диагностика

- Занят 3000: остановите второй экземпляр app/dev server. Занят 5432: проверьте
  другой локальный PostgreSQL; не останавливайте чужие сервисы автоматически.
- Ошибки сервера видны в `docker compose logs -f app` или `docker logs <контейнер>`.
  Записи Atlas в stdout содержат `level: error`, событие, операцию (например,
  `plan_changes`) и безопасную диагностику. Код PostgreSQL `42703` и поле
  `missingColumn` помогают обнаружить неприменённую миграцию, даже если MCP ответил
  HTTP 200 с ошибкой инструмента. SQL, параметры и строки подключения в этих записях
  отсутствуют.
- Health 503: ищите `DB_UNAVAILABLE` в журнале приложения. Для отдельной команды
  миграции или seed ищите `DB_COMMAND_FAILED` в выводе её контейнера.
- После смены паролей старый volume сохраняет прежние роли: синхронизируйте их
  отдельно, не удаляйте данные.
- Ошибка pnpm install из-за scripts/policies: в pnpm-workspace.yaml разрешён
  install-script esbuild и закреплены исключения по возрасту для выбранного Mantine;
  не отключайте все проверки пакетов глобально.
- Reset отказан: убедитесь, что APP_ENV=test, RESET_DATABASE=atlas_test, URL ведёт
  в локальную Compose atlas_test, primary доступна, COMPOSE_PROJECT_NAME совпадает.

[Сквозная приёмка](specs/001-bootstrap-environment/quickstart.md) и
[результаты проверки](specs/001-bootstrap-environment/verification.md) отделяют
реализованное окружение от будущих продуктовых возможностей.

## Площадки

Люди правят площадки формами на `/hostings`. Агенты используют MCP
`/api/mcp`. Контракт — [MCP Hosting](specs/004-infrastructure-mcp/contracts/mcp.md).
У площадки выбирают тип: «Аренда облака» (`cloud-rental`) или «Собственная площадка» (`owned`).
После обновления существующие записи показывают «Не указан», пока пользователь явно не выберет тип.
Проверка форм среза 003 остаётся в [отчёте](specs/003-hostings/verification.md);
её REST-часть снята.

Имя агента — необязательный заголовок `x-atlas-agent` (до 200 символов). Оно
попадает в историю и не подтверждает личность.

```sh
curl -s -X POST http://localhost:3000/api/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -H 'x-atlas-agent: demo-agent' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"create_hosting","arguments":{"name":"YC SHOP","hosting_kind":"cloud-rental","provider":"yandex-cloud"}}}'
```

Веб-список принимает только `page` и `page_size` и показывает архивные площадки.
По умолчанию во всех списках каталога и MCP — 50 записей на странице; явный `page_size` — 1–100.
Изменение, архив, возврат и откат требуют актуальную `expected_revision`.
Устаревшая ревизия не затирает площадку. Повтор slug или внешнего ключа
возвращает UUID и slug владельца. Служебные поля в аргументы не передаются.
Slug можно не задавать при создании: он получается из имени один раз, включая кириллицу.

Ссылки и закрытие вкладки предупреждают о несохранённых правках. Back внутри SPA
дополнительно защищён через Navigation API там, где браузер его поддерживает;
в браузерах без него гарантируется только beforeunload при уходе из документа.
Сохраните форму перед Back в таком браузере. Открытый режим P0 не подтверждает
личность инициатора. Свободные поля не предназначены для паролей, ключей и токенов.


### Команды и серверы

`/teams` и `/hosts` — таблицы с фильтрами в URL, просмотром и редактором.
У серверов есть hostname, IPv4/IPv6, стек, площадка и команда-владелец.
Сервер без своей команды наследует команду площадки.
Существующий `/hostings` сохраняет список площадок.

MCP `/api/mcp` дополнен полным циклом Team и Host: `list_teams`, `get_team`,
`create_team`, `update_team`, `archive_team`, `restore_team`, `revert_team`,
`list_team_history` и соответствующими инструментами `host`/`hosts`.
`get_object_relations` читает связи и вычисленных ответственных. `list_changes`
показывает общий журнал. Поля, фильтры и ошибки описаны в
[контракте каталогов](specs/005-teams-hosts/contracts/catalog.md).

### Ресурсы данных и внешние системы

В `/data` задаются движок, стек и одно необязательное место размещения ресурса:
площадка, сервер или Kubernetes-кластер. В `/external-systems`
ведётся каталог внешних систем и API. В `/kubernetes-clusters` можно добавить кластер
для выбора в форме ресурса.
Карточки показывают исходящие и входящие связи. Для версии с типом
`ExternalSystem` требуется чистая БД; примените к ней `pnpm db:migrate`.

Имена инструментов и поля запроса описаны в
[контракте MCP](specs/007-data-external-systems/contracts/mcp.md).

### Организации

`/organizations` — справочник юридических лиц и компаний. Карточка организации
показывает входящие связи с командами, площадками, внешними системами
и продуктами, для которых она выступает заказчиком.
Организацию назначают при создании источника или через его панель связей.
В MCP используется `organization_id`.
[Контракт организаций](specs/013-organizations/contracts/catalog.md).

### Продукты и сервисы

В `/products` назначаются команда-владелец и организация-заказчик.
Из карточки продукта можно открыть любой его сервис. В `/services` задаются
продукт, собственная команда и связи с репозиториями, площадками, ресурсами данных,
внешними системами и сервисами. При отсутствии собственной команды карточка
показывает команду продукта и ссылку на него. Связи видны также на карточках целей.

[Контракт MCP](specs/015-product-service-catalog/contracts/catalog.md) ·
[Сценарий приёмки SHOP](specs/015-product-service-catalog/quickstart.md).
