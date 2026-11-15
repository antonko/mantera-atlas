# План реализации: подготовительное окружение Atlas

**Ветка Git**: `codex/bootstrap-environment` | **Дата**: 2026-11-15 | **Спецификация**: [spec.md](spec.md)

**Вход**: `specs/001-bootstrap-environment/spec.md`.
Скрипт setup-plan вернул логическое имя фичи `001-bootstrap-environment`; фактическая ветка — `main`, hook создания ветки отсутствует. При начале реализации создать `codex/bootstrap-environment`, если работа не перенесена пользователем в другую ветку.

## Краткое описание

Создать один минимальный проект Next.js: стартовая страница на Mantine, готовность по доступности PostgreSQL, воспроизводимое dev/test-окружение, служебная миграция без предметных таблиц, безопасные команды, интеграционные проверки и один production-образ. Конечные продуктовые требования ТЗ сохраняются, но CRUD, предметная схема и доменный seed в этот этап не входят.

## Технический контекст

**Язык и среда**: TypeScript 7.0.2, Node.js 26.13.1 LTS; одинаковые версии локально, в Docker и CI. pnpm 12.21.0 в `packageManager`, Node в `.node-version` и `engines`.

**Основные зависимости**: Next.js 16.4.6, React/React DOM 19.3.1, Mantine core/hooks 9.8.1, Drizzle ORM 0.45.4, node-postgres (`pg`) 8.23.1. Подтверждение версий и источники — [research.md](research.md).

**Инструменты разработки**: drizzle-kit 0.31.11, Biome 2.6.7, Vitest 5.1.0, Vite 8.3.8 (peer Vitest), esbuild 0.28.2 для отдельного runtime CLI. PostCSS и Mantine PostCSS preset/simple-vars — по совместимым stable-версиям, точные patch-версии и версии `@types/*` фиксируются при первой установке в package.json и lockfile; не использовать плавающие диапазоны или prerelease. Это механическая фиксация, не открытый архитектурный вопрос.

**Хранение**: PostgreSQL 18.7 (`postgres:18.7-bookworm`); образ Debian, именованный volume на `/var/lib/postgresql` с учётом layout PostgreSQL 18. `atlas_dev` и `atlas_test`, отдельные роли без superuser; технический журнал миграций Drizzle, без предметных таблиц.

**Проверки**: Vitest, реальный PostgreSQL, node environment, `fileParallelism: false`, без concurrent-тестов. `pnpm check`: Biome CI → TypeScript → integration tests. Production smoke и backup/restore — отдельные приёмочные проверки.

**Платформа**: Linux Docker (локально также macOS/Linux с Node и Docker Compose v2). Приложение на порту 3000, локальный PostgreSQL на loopback-порту 5432.

**Тип проекта**: одно web-приложение, не monorepo; инфраструктурные скрипты в том же репозитории и образе.

**Цели производительности**: общий интеграционный прогон после установки и готовности БД — до минуты по ТЗ; health ограничен таймаутом подключения/запроса до 3 секунд. Новых продуктовых целей нагрузки нет.

**Ограничения**: сборка не требует БД; runtime без dev-зависимостей, непривилегированный пользователь; секреты только из окружения. Никаких Discovery/workers, аккаунтов, Kubernetes/Helm, продуктовых заглушек.

**Масштаб**: одна стартовая страница, один health endpoint, две постоянные локальные базы; отдельная временная `atlas_restore` только для проверки восстановления.

## Проверка конституции

Проверка выполнена до исследования и повторена после проектирования.

| Принцип | До исследования | После проектирования / основание |
| --- | --- | --- |
| I. Ограниченный продукт | Пройден | Только подготовительное основание; FR-014, нет Discovery, дополнительных сервисов и auth |
| II. Каноническая модель | Пройден | PostgreSQL, служебная миграция без предметной модели; будущие типы и правила не дублируются |
| III. Единый доменный слой | Пройден | `domain/` сохранён пустым; seed не пишет данные; env и DB не содержат предметных правил; секреты не выводятся |
| IV. Атомарные изменения и история | Не применяется к предметным операциям | Предметных записей нет; миграции используют штатный транзакционный migrator; будущий аудит не имитируется |
| V. Проверка поведения | Пройден | Матрица FR/SC, реальные БД, последовательные тесты, негативные сценарии и backup roundtrip |
| Технические ограничения | Пройден | Один Next.js проект, один Dockerfile/production-образ, внешняя БД, структура раздела 9 |
| Workflow и управление | Пройден | Один spec/plan; tasks создаются следующим шагом; требования ТЗ 0.19 и конституции 2.0.0 сохранены |

**Границы поставки, не изменения ТЗ**: разделы 9.2 и 11 описывают конечный P0 с доменным seed и полноценным каталогом. В текущей фиче seed — явная операция без записи, а схема — только служебный журнал. Это прямо задано FR-007/008/014 и допущениями spec; при приёмке не заявлять выполнение всех критериев раздела 11. Неразрешённых конфликтов нет.

## Структура проекта

### Документация фичи

```text
specs/001-bootstrap-environment/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── checklists/requirements.md
└── contracts/
    ├── health.md
    └── environment-and-commands.md
```

`tasks.md` появится только при `$speckit-tasks`.

### Исходный код и конфигурация — целевая структура

```text
src/
├── app/
│   ├── layout.tsx
│   ├── page.tsx
│   └── api/
│       ├── health/route.ts
│       ├── v1/.gitkeep
│       └── mcp/.gitkeep
└── server/
    ├── env.ts
    ├── domain/.gitkeep
    ├── db/
    │   ├── client.ts
    │   ├── schema.ts
    │   ├── migrate.ts
    │   ├── safety.ts
    │   └── migrations/       # bootstrap SQL и metadata от установленного kit
    └── seed/index.ts         # явный no-op, без записей в БД
scripts/
├── db-cli.ts                 # migrate/seed и проверка безопасной цели
├── build-db.mjs              # esbuild Node CJS bundle, без собственного framework CLI
├── db-reset.ts               # только выделенная локальная atlas_test
├── db-backup.sh
├── db-restore.sh
└── docker/
    ├── init-db.sh
    └── dev-entrypoint.sh
tests/
├── setup.ts
├── migrations.test.ts
├── health.test.ts
└── database-safety.test.ts
.github/workflows/check.yml
Dockerfile
docker-compose.yml
.dockerignore
.env.example
.node-version
package.json
pnpm-lock.yaml
next.config.ts
next-env.d.ts
tsconfig.json
biome.json
postcss.config.cjs
drizzle.config.ts
vitest.config.ts
README.md
```

`schema.ts` — пустой экспорт без таблиц; `.gitkeep` сохраняет согласованные каталоги без фиктивных endpoints. Не создавать `public/`, если он не используется, и не требовать его копирования в Dockerfile при отсутствии.

## Этап 0 — исследование и решения

Результаты: [research.md](research.md). Проверены официальные документы и стабильные версии. Основные решения: ленивое подключение к БД, штатный Drizzle migrator, custom bootstrap `SELECT 1`, отдельный CJS bundle команд, роли и ограничения для тестов, native PostgreSQL backup/restore.

## Этап 1 — проектирование

### Приложение и конфигурация

Стартовая страница на русском с заголовком Atlas и сообщением о подготовительном этапе; без навигации к несуществующим функциям. Root layout подключает Mantine CSS/provider и штатную настройку цветовой схемы. Доменный слой пустой, `next/*` в нём не появляется.

Обязательные переменные валидируются при запуске соответствующей операции. DB pool создаётся лениво: `next build` и генерация миграций не подключаются к БД. Next загружает `.env` штатно; Node CLI использует `--env-file-if-exists=.env`. Для тестов env загружается до чтения настроек. Небольшие проверки строк/URL — стандартными средствами, Zod пока не нужен.

Один `.env.example` с пустыми секретными полями и описанием заполнения. URL для хоста указывает `localhost`; Compose задаёт только `DB_HOST_OVERRIDE=db`, общий parser меняет hostname через URL API, не заменой текста. Полный URL не печатать, пароль в URL должен быть percent-encoded. `NODE_ENV` управляет режимом фреймворка; назначение базы проверяется отдельно.

### База, миграции и безопасность

Init-скрипт локального PostgreSQL создаёт `atlas_dev`/`atlas_test` и роли `atlas_app`/`atlas_test_owner` с разными паролями; обе роли без superuser/createdb/createrole. У каждой роль-владение только своей базой. Администратор используется только init/reset/созданием restore-базы, не приложением и не тестами. На базах убрать CONNECT у PUBLIC и выдать владельцу, чтобы тестовая роль не могла подключиться к dev. Init запускается только при пустом volume; для существующего volume инструкция явно объясняет отдельную проверку/донастройку без удаления volume.

Bootstrap генерируется установленным `drizzle-kit generate --custom --name=bootstrap`; SQL `SELECT 1;`. Используются metadata kit и штатный `drizzle.__drizzle_migrations`, не свой журнал. `db:generate` для будущей пустой схемы возвращает «нет изменений»; bootstrap создаётся один раз при реализации. Ошибка миграции — ненулевой exit, ошибка не записывается как применённая. Миграции запускаются одним процессом до старта приложения; распределённый запуск нескольких migrator вне области этапа.

`TEST_DATABASE_URL` никогда не получает fallback из `DATABASE_URL`. До любого тестового DDL/очистки общий guard проверяет `APP_ENV=test`, имя ровно `atlas_test`, фактические `current_database()` и `current_user=atlas_test_owner`, отсутствие superuser и совпадения с фактической основной базой. Нельзя ограничиться сравнением строк URL: localhost и IP могут быть алиасами. Если основная база недоступна или безопасность не подтверждена, разрушительная операция не выполняется.

`db:reset` — явное пересоздание только `atlas_test` в локальном Compose, с `APP_ENV=test` и `RESET_DATABASE=atlas_test`. После проверки фактической цели использует локального администратора через Compose, пересоздаёт базу с прежним владельцем, применяет миграции и вызывает seed. На primary `atlas_dev`, неизвестной базе, внешнем сервере и в production команда отклоняется. Она не входит в обычный запуск и не удаляет volumes. Админский URL не передаётся приложению или tests.

Перед каждым тестом guard повторно подтверждает цель, затем очищаются только принадлежащие тесту данные. Bootstrap журнал сохраняется, кроме сценариев проверки миграций/reset, где он целенаправленно пересоздаётся в `atlas_test`. Временные контрольные таблицы тестов не входят в schema.ts и поставляемые миграции.

### Docker и автоматические проверки

Dockerfile: base image `node:26.13.1-bookworm-slim`; общая фиксированная Node Debian slim основа → зависимости → dev → builder → runner. В dev исходники смонтированы, зависимости — отдельный volume; entrypoint выполняет frozen install для синхронизации volume с lockfile, затем миграции и `next dev`. `db` имеет volume и healthcheck; `app` ожидает его готовности. Не пробрасывать админские настройки в app.

Builder выполняет Next standalone build и esbuild bundle инфраструктурного CLI (Node CJS, runtime-зависимости включены, необязательный `pg-native` external; нативный драйвер не используется). Runner получает standalone, `.next/static`, bundle и SQL/metadata; без pnpm, TypeScript, drizzle-kit, esbuild, Vitest и dev node_modules. Явно проверить миграции из runner: tracing приложения не гарантирует включение CLI. Команда по умолчанию — `node server.js`; миграции — `node dist/db-cli.cjs migrate`. Только dev автоматически мигрирует при старте.

Biome: recommended, react/next domains, nursery noFloatingPromises=error, noExplicitAny=warn; без `--error-on-warnings`. TypeScript: strict, noFallthroughCasesInSwitch; без noUncheckedIndexedAccess/exactOptionalPropertyTypes. Проверка типов должна работать на чистом клоне, включая генерируемые Next route types: перед `tsc --noEmit` запускать `next typegen`, не требовать предварительного dev/build.

CI — GitHub Actions, поскольку репозиторий ещё не содержит другого CI; если при реализации обнаружится иной CI, использовать его и синхронизировать план. Временный PostgreSQL той же версии, init таких же ролей/баз, frozen install, `pnpm check`, production build и smoke миграций/health из финального образа. Runner/restore-проверки используют одноразовые БД. Никакой публикации образа или deploy; настройка branch protection в удалённом сервисе требует отдельного доступа и не входит в файлы проекта.

### Контракты и проверка результата

- [Модель технических данных](data-model.md).
- [Health endpoint](contracts/health.md).
- [Окружение и команды](contracts/environment-and-commands.md).
- [Сценарии сквозной проверки](quickstart.md).

| Требования | Приёмка |
| --- | --- |
| FR-001–005, SC-001 | Оба режима запуска с чистого клона, hot reload, конфигурация, отсутствие продуктовых заглушек |
| FR-006–009, SC-002/006 | Повторные миграции/перезапуски, контрольные dev-данные, guard до DDL, безопасный test reset |
| FR-010, SC-004 | 200/503 health на реальной БД, отказ и восстановление подключения |
| FR-011, SC-003 | pnpm check на чистом клоне/CI, негативная проверка кода завершения |
| FR-012, SC-004 | Build без DATABASE_URL, migrate из runner, непривилегированный запуск |
| FR-013, SC-005 | Документированный backup roundtrip на временных контрольных данных |
| FR-014, SC-007 | Только служебные таблицы, нет продуктовых функций, проверена каждая команда |

## Учёт сложности

Нарушений конституции и исключений нет. Новые инфраструктурные зависимости ограничены текущими проверяемыми сценариями. Не создавать общую систему команд, repository pattern, отдельный backend, абстрактный конфиг-провайдер или собственный migration runner.

## Завершение workflow

Phase 0 и Phase 1 завершены. Constitution Check повторно пройден. `.specify/extensions.yml` отсутствует; before_plan/after_plan hooks не зарегистрированы. Следующий шаг — `$speckit-tasks`.

При реализации `.dockerignore` исключает `.env*` (кроме публичного примера), `.git`, локальные сборки, зависимости и дампы. Для dev-only reset esbuild создаёт отдельный `dist/db-reset.cjs`, который не копируется в runner. `pnpm start` загружает `.env` средствами Node env-file.

## Уточнения при реализации

- Учтён добавленный владельцем DESIGN.md 1.0: общая тема в `src/theme/`, semantic tokens, локальные Halvar 400/500/700 из утверждённого источника e-coupon-next, переключатель темы, CSS Modules. Это оформление только стартовой страницы, не продуктовые экраны. Матрица браузерной проверки и скриншоты — в verification.md.
- pnpm 12 требует `pnpm-workspace.yaml` даже в одном проекте для allowBuilds/esbuild и двух точных исключений возраста выбранного Mantine; это конфигурация менеджера пакетов, не monorepo.
- В slim-контейнере npm пропустил optional native-пакет pnpm, оставив launcher, который падает с signal 11. В tooling явно устанавливается официальный `@pnpm/exe.linux-<arch>@12.21.0`, затем выполняется штатный install.js. Версия pnpm не меняется. Сертификаты доступны в tooling; runner не содержит менеджер пакетов.
- `pnpm test` сначала собирает CLI для проверок seed/reset с чистого клона. Вспомогательные сценарии `scripts/verify-infrastructure.mjs` и `scripts/verify-runner.mjs` повторно используются локально и CI. Они не вводят framework тестирования UI.
