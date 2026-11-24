# Исследование: подготовительное окружение

**Дата проверки**: 2026-11-15. Это решения для реализации, а не отчёт об успешном запуске приложения.

## 1. Стабильные версии и воспроизводимость

**Решение**: Node.js 26.13.1 LTS, pnpm 12.21.0, Next.js 16.4.6, React/React DOM 19.3.1, TypeScript 7.0.2; Mantine 9.8.1; PostgreSQL 18.7; Drizzle ORM 0.45.4 / kit 0.31.11; Biome 2.6.7; Vitest 5.1.0 / Vite 8.3.8; pg 8.23.1; esbuild 0.28.2. Точные пакеты и транзитивные зависимости фиксируются lockfile при реализации, installation/CI используют frozen-lockfile. Совместимость всей комбинации доказывается первой сборкой и интеграционными проверками; чтение документации этого не доказывает.

**Обоснование**: ТЗ требует актуальные стабильные версии на старте. PostgreSQL 19 на дату исследования ещё RC, поэтому выбирается стабильная ветка 18. Нельзя автоматически брать prerelease Drizzle 1.0 вместо стабильной пары. Для PostCSS/@types точные stable patch фиксируются при установке после проверки peers; архитектурного выбора здесь нет.

**Альтернативы**: старые шаблоны со старыми Node/Next; плавающие latest в Dockerfile; RC Drizzle/PostgreSQL — отклонены. Не добавлять второй TypeScript-компилятор ради обхода несовместимости; если сборка выявит реальный конфликт stable-пакетов, явно зафиксировать его и согласовать изменение требования, не молча понижать версию.

**Источники**: [Node LTS release](https://nodejs.org/en/blog/release/v26.13.1), [Next registry](https://registry.npmjs.org/next/latest), [React registry](https://registry.npmjs.org/react/latest), [TypeScript registry](https://registry.npmjs.org/typescript/latest), [pnpm registry](https://registry.npmjs.org/pnpm/latest), [pnpm pinning](https://pnpm.io/package_json), [PostgreSQL 18.7](https://www.postgresql.org/docs/release/18.7/), [Drizzle releases](https://github.com/drizzle-team/drizzle-orm/releases), [Biome releases](https://github.com/biomejs/biome/releases), [Vitest registry](https://registry.npmjs.org/vitest/latest), [Vite release](https://github.com/vitejs/vite/releases/tag/v8.3.8), [pg package](https://github.com/brianc/node-postgres/blob/master/packages/pg/package.json), [esbuild release](https://github.com/evanw/esbuild/releases/tag/v0.28.2), [Mantine setup](https://mantine.dev/guides/next/).

## 2. Минимальный Next.js и Mantine

**Решение**: App Router, русская стартовая страница, Mantine core/hooks, штатные CSS/provider/ColorSchemeScript/mantineHtmlProps, официальный PostCSS setup. Оставить domain и будущие адаптеры пустыми каталогами; без обработчиков, возвращающих фиктивные результаты.

**Обоснование**: Mantine уже выбран ТЗ. Стартовой странице не нужны формы, уведомления, поиск, графы или MCP. Lazy DB initialization позволяет выполнить build без DATABASE_URL; чтение env и создание pool происходят при runtime-операции.

**Альтернативы**: полный create-app preset с лишними инструментами, ручная замена Mantine другой UI-библиотекой, установка всех продуктовых пакетов заранее — отклонены.

**Источники**: [Mantine Next setup](https://mantine.dev/guides/next/), [Next environment variables](https://nextjs.org/docs/app/guides/environment-variables).

## 3. Production-образ и отдельная команда миграций

**Решение**: Next standalone, Node Debian slim, непривилегированный runner. Явно копировать static assets и при наличии public. Отдельный Node CJS bundle миграционного CLI собирать esbuild вместе с JS runtime-зависимостями; pg-native пометить external, он не используется. SQL и migration metadata копировать отдельно. Runtime запускает Node, не pnpm/tsx/drizzle-kit.

**Обоснование**: Next tracing не является упаковщиком независимого CLI. Bundle закрывает этот пробел без копирования всех dev node_modules и без второго production-образа. Проверка миграций из финального образа обязательна.

**Альтернативы**: отдельный migration image — нарушает выбранную поставку; запуск TypeScript через dev-зависимость в runner — нарушает ограничение; надежда на tracing без smoke — непроверяемо.

**Источники**: [Next output standalone](https://nextjs.org/docs/app/api-reference/config/next-config-js/output), [esbuild bundling/platform](https://esbuild.github.io/api/#platform).

## 4. Миграция без предметной схемы

**Решение**: custom migration `drizzle-kit generate --custom --name=bootstrap`, SQL `SELECT 1;`; metadata генерирует установленный kit. Применение — runtime `drizzle-orm/node-postgres/migrator`; журнал по умолчанию `drizzle.__drizzle_migrations`.

**Обоснование**: Есть реальный артефакт миграции и проверяемая идемпотентность без фиктивных таблиц. Ошибки и повторное применение проверяются на реальной тестовой базе. Генератор не должен требовать подключения при пустой схеме.

**Альтернативы**: преждевременные entities/relations/audit; собственная таблица версий; db push вместо версионируемых миграций — отклонены.

**Источники**: [Drizzle generate custom](https://orm.drizzle.team/docs/drizzle-kit-generate), [Drizzle migrate](https://orm.drizzle.team/docs/drizzle-kit-migrate), [runtime migrations](https://orm.drizzle.team/docs/migrations). Latest docs могут показывать иное поколение metadata: использовать формат стабильного установленного kit.

## 5. Изоляция и безопасные команды

**Решение**: atlas_dev и atlas_test, разные роли и пароли, никакого fallback test URL. Guard проверяет назначение, фактическую базу/роль, не-superuser и отличие от primary до DDL. Reset работает только с локальной Compose atlas_test, через отдельный административный путь; не с произвольным URL. Тесты работают тестовой ролью, не администратором. Для Compose меняется только host через структурный parser URL.

**Обоснование**: Одного NODE_ENV или сравнения строк DSN недостаточно. Разные credentials/права и фиксированные имена ограничивают ошибочную цель. Неизвестная конфигурация — отказ. Отдельные базы и роли — изоляция данных, а не пользовательские площадки Atlas.

**Альтернативы**: один DSN для dev/tests; reset основной базы по умолчанию; удаление volume; автоматический сброс при старте — отклонены.

**Источники**: [PostgreSQL privileges](https://www.postgresql.org/docs/18/ddl-priv.html), [official PostgreSQL Docker image](https://hub.docker.com/_/postgres). Конкретные guard-проверки — проектное решение, не гарантия ORM.

## 6. Контроль качества

**Решение**: Biome recommended, react/next domains, noFloatingPromises error, noExplicitAny warning. Проверка типов strict и noFallthroughCasesInSwitch, без дополнительных строгих флагов. Перед tsc выполнить Next typegen. Vitest node, fileParallelism false, без concurrent и моков БД; проверять миграции/health/guards, не пустые папки и каждый helper.

**Обоснование**: Выполняются ТЗ 9.1/9.3 и критерии этой фичи. Включение noFloatingPromises активирует нужный types scanner. Предупреждения не превращаются в ошибки. Чистый клон не зависит от наличия `.next` после предыдущего запуска.

**Альтернативы**: ESLint/Prettier, jsdom/UI test framework, Playwright, coverage gates, мок PostgreSQL — не требуются.

**Источники**: [Biome noFloatingPromises](https://biomejs.dev/linter/rules/no-floating-promises/javascript/), [Biome domains](https://biomejs.dev/linter/domains/), [Biome CLI](https://biomejs.dev/reference/cli/), [Vitest fileParallelism](https://vitest.dev/config/fileparallelism), [Vitest parallelism](https://vitest.dev/guide/parallelism), [Next CLI typegen](https://nextjs.org/docs/app/api-reference/cli/next).

## 7. Готовность, резервное копирование и восстановление

**Решение**: health на каждый запрос выполняет SELECT 1, 200/503, no-store, без DSN/driver error. Backup — pg_dump custom; restore — pg_restore с exit-on-error, single-transaction, no-owner, no-privileges в отдельную пустую atlas_restore. Клиенты PostgreSQL той же major-версии — из контейнера db. Без --clean/--create. Контрольная таблица создаётся только в atlas_test для приёмки и не становится частью миграций.

**Обоснование**: Статус проверяет фактическую зависимость; roundtrip подтверждает возможность восстановления, а не только создания файла. Основная dev-база не очищается.

**Альтернативы**: статический health, «проверка» по факту запуска процесса; восстановление поверх primary; backup без restore — не удовлетворяют spec.

**Источники**: [Next Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers), [pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html), [pg_restore](https://www.postgresql.org/docs/18/app-pgrestore.html).

## Результат исследования

Открытых архитектурных вопросов нет. Полная совместимость выбранных версий и работоспособность сборки, Docker, миграций и restore требуют исполняемых проверок при реализации. Ни одна из них пока не объявляется пройденной.

Поддержка TypeScript 7 подтверждена [документацией Next.js](https://nextjs.org/docs/app/api-reference/config/typescript): используется локальный tsc CLI. Не отключать его через useTypeScriptCli=false. Проверка совместимости всей комбинации зависимостей остаётся обязательной при реализации.

## Исполняемая проверка решений

Реестр подтвердил выбранные версии. Frozen install и host build выполнены на Node 26.13.1; типы и интеграционный прогон проходят. В npm Docker tooling обнаружен пропуск native optional-пакета pnpm: launcher размером 47 KB падал ещё на `pnpm --version`, libatomic уже был установлен. Решение — явная установка официального architecture package той же версии и штатный install.js. Сбой не связан с приложением или миграциями; итог Docker-проверки указан в verification.md.
