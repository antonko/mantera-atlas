# Проверка

1. Запустить существующий PostgreSQL (`docker compose up -d db`), настроить DATABASE_URL и отдельный TEST_DATABASE_URL по `.env.example`.
2. `pnpm db:migrate`, `pnpm db:seed`, повторить seed: UUID и ручные правки сохраняются.
3. `pnpm check`, `pnpm build`.
4. `pnpm dev`; пройти US1–US3 на `/teams`, `/hosts`, `/infrastructure`, `/changes`. Создать команду и сервер, назначить команды аккаунта, проверить наследование, убрать и вернуть собственную связь, архивировать цель и проверить правила новых/старых связей, конфликт ревизий в двух вкладках и откат.
5. MCP initialize/tools/list и tools/call по [контракту](contracts/catalog.md); проверить повтор slug и binding, историю и фильтры.
6. UI: обе темы 1440×900, 1366×768, 768×1024, 390×844, форма 320px и Modal 844×390; клавиатура, reduced motion, длинные данные, ошибки, пустые состояния, сохранение и конфликт. Скриншоты только в игнорируемом screenshots/, результат в verification.md.
