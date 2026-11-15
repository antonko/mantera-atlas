# Контракт окружения и команд

Документ описывает **целевой** интерфейс после реализации. Команды реализованы; фактическая приёмка описана в verification.md фичи. Переменные и ограничения — [data-model.md](../data-model.md).

## Режимы и конфигурация

Один `.env.example` копируется в `.env`. Пользователь заполняет пустые секретные поля и локальные URL; пароли в URL percent-encoded. Никаких действующих секретов в примере. Приложение использует `DATABASE_URL`, тесты — только `TEST_DATABASE_URL`. APP_ENV для dev — development; скрипт тестирования явно задаёт test. Production требует production.

Compose переопределяет hostname на db через DB_HOST_OVERRIDE, остальную часть URL сохраняет. Админский пароль доступен только контейнеру db и явно вызываемой локальной операции reset. Приложение и тесты — разные непривилегированные роли.

Основной локальный запуск: `docker compose up --build`. Существующий volume сохраняется; app ждёт health db, синхронизирует dev dependencies с lockfile, применяет миграции и запускает dev server. Другой режим: `docker compose up -d db`, затем команды pnpm на хосте. Тестовая база создаётся init-скриптом на пустом volume; существующий volume не уничтожается ради повторной инициализации.

## Команды проекта

| Команда | Действие / результат |
| --- | --- |
| `pnpm install --frozen-lockfile` | Установить зафиксированные зависимости; несовместимый manifest/lock — ошибка |
| `pnpm dev` | Dev server на 3000, hot reload; миграции на хосте выполняются явно до запуска |
| `pnpm build:db` | Собрать Node CJS bundle инфраструктурного CLI без подключения к БД |
| `pnpm build` | Next standalone + build:db; без DATABASE_URL и без работающей БД |
| `pnpm start` | Запуск локальной собранной standalone-поставки с её static assets; не мигрирует автоматически |
| `pnpm check` | Biome ci, Next typegen + tsc --noEmit, Vitest run последовательно; ошибка любого шага — общий неуспех |
| `pnpm lint` | Biome ci, предупреждения не блокируют |
| `pnpm typecheck` | Next typegen и tsc --noEmit, работает без прежнего build/dev |
| `pnpm test` | Последовательные интеграционные проверки в atlas_test, APP_ENV=test; отказ при отсутствии test URL |
| `pnpm db:generate` | drizzle-kit generate по пустой schema.ts; сейчас «нет изменений», без подключения к БД |
| `pnpm db:migrate` | build:db и применение миграций к DATABASE_URL; повторный запуск безопасен |
| `pnpm db:seed` | build:db и явное сообщение «Демо-данные ещё не реализованы», exit 0, без соединения и записи данных |
| `APP_ENV=test RESET_DATABASE=atlas_test pnpm db:reset` | Явное локальное пересоздание только Compose atlas_test, применение миграций и seed; без удаления volume |
| `pnpm db:backup -- /absolute/path/backup.dump` | pg_dump custom из локальной atlas_test через контейнер db; exit 0 только после успешного завершения |
| `pnpm db:restore -- /absolute/path/backup.dump` | Восстановление только в заранее созданную пустую локальную atlas_restore; отказ от неизвестной/непустой цели |

Backup/restore обёртки используют PostgreSQL clients контейнера db той же major-версии, не требуют pg_dump на хосте. В этом этапе обёртки намеренно работают только с выделенными проверочными базами. README дополнительно описывает штатный pg_dump/pg_restore для внешней production-БД без включения её credentials в команды/логи и без проверки на реальных пользовательских данных.

Файл backup не должен перезаписываться молча; ошибка не оставляет файл под именем успешного архива (временный файл и atomic rename). Restore: pg_restore --exit-on-error --single-transaction --no-owner --no-privileges, без --clean/--create. Имена баз не берутся из архива или произвольного shell-ввода.

## Production-образ

- Сборка: `docker build --target runner -t atlas:bootstrap .`.
- Миграции из **того же** образа: `node dist/db-cli.cjs migrate` вместо команды по умолчанию.
- Запуск: `node server.js`, HOSTNAME=0.0.0.0, PORT=3000, APP_ENV=production.
- Подключение к внешней БД — через окружение; в runner нет dev tools и pnpm.
- Reset, backup/restore и generate — локальные инструменты; их наличие в production-образе не требуется. В runtime bundle достаточно migrate/seed, служебных проверок env и драйвера.

## Ошибки и безопасность

Все CLI возвращают 0 при успехе, ненулевой код при некорректных аргументах, конфигурации, отказе guard или зависимой операции. Сообщение называет настройку/операцию, не раскрывает значение секрета или DSN. Shell subprocess запускается с массивом аргументов и окружением, без конкатенации shell-кода с пользовательским вводом.

До reset/очистки проверяются фактические база и роль, назначение test, отдельность primary; недоступность primary означает отказ, а не разрешение. URL с альтернативным hostname той же базы не обходит guard. У тестовой роли нет прав на primary. Reset ограничен локальным сервисом Compose и пересоздаёт CONNECT grants после создания базы.

Не использовать docker compose down -v, TRUNCATE/DROP в primary и административный доступ для общего test runner. Тесты не зависят от seed.

`build:db` также собирает отдельный dev-only `dist/db-reset.cjs`; reset-script не попадает в runner. Локальный `pnpm start` загружает `.env` через Node env-file.
