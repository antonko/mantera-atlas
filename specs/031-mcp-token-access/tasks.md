# Задачи: доступ MCP по персональному ключу

Вход: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [модель](data-model.md), [контракт](contracts/mcp.md).

## Фаза 1: подготовка

- [X] T001 Проверить требования/указатель/игнорирование и согласовать открытие MCP в .specify/memory/constitution.md и docs/Atlas_Development_DevOps_Spec_v02.md; прочитать локальные docs Next.js и применимые UI/React навыки

## Фаза 2: общая основа

- [X] T002 Добавить интеграционные сценарии авторизации, ролей, отзыва и логов в tests/mcp-access.test.ts, tests/mcp-keys.test.ts; подготовить криптографический OIDC fixture для tests/oidc-flow.test.ts (SC-001–006)
- [X] T003 Добавить atlas_mcp_grants в src/server/db/schema.ts и штатную миграцию; реализовать SQL в src/server/db/mcp-grants.ts и поиск/отзыв ключа в src/server/db/mcp-keys.ts (FR-001,003,005)

## Фаза 3: US1 — подключение по ключу

Независимая проверка: ключ reader читает, editor пишет; cookie/неверный ключ не открывают каталог.

- [X] T004 [US1] Реализовать проверку Bearer/issuer/свежего разрешения в src/server/auth/mcp.ts, общую конфигурацию в src/server/auth/provider.ts (FR-001,003, SC-001)
- [X] T005 [US1] Открыть src/app/api/mcp/route.ts через src/server/mcp/http.ts с createMcpHandler, Origin/Host/no-store/безопасными ошибками и структурированным src/server/log-mcp.ts (FR-001,006,008)
- [X] T006 [US1] В src/server/mcp/infrastructure.ts явно классифицировать каждый инструмент reader/editor, проверять до доменного вызова; отклонять неизвестные инструменты без разрешения (FR-002, SC-002)
- [X] T007 [US1] Сделать подтверждённый MCP-контекст в src/server/domain/catalog.ts, обновить tests/catalog-fixtures.ts и затронутые MCP/доменные тесты, проверить автора/ревизии/атомарность (FR-004,008, SC-005)

## Фаза 4: US2 — автономные текущие права

Независимая проверка: понижение/группы/блокировка и провайдер down при истёкшем окне; конкурентная ротация.

- [X] T008 [US2] Добавить AES-GCM шифрование и настройку OIDC_TOKEN_ENCRYPTION_KEY в src/server/auth/provider.ts и src/server/env.ts; сохранять автономное разрешение при подтверждённом входе через src/server/auth/oidc.ts и src/server/db/auth.ts (FR-003,006)
- [X] T009 [US2] Реализовать сериализованный refreshTokenGrant/UserInfo, проверку sub/issuer, ротацию даже при отказе групп, TTL от начала, fail-closed и повторную проверку ключа в src/server/auth/mcp.ts и src/server/db/mcp-grants.ts (FR-003, SC-003)
- [X] T010 [US2] Расширить tests/oidc-flow.test.ts для проверки настоящих подписанных ответов refresh/userinfo, понижения/блокировки/ошибок/ротации/старого callback без моков БД; включить offline_access/rotation в scripts/docker/oidc.json и docker-compose.yml (SC-003,006)

## Фаза 5: US3 — отзыв, подключение и журнал

Независимая проверка: отмена/отзыв/конфликт/изоляция двух владельцев и журнал без секретов.

- [X] T011 [US3] Добавить CAS-отзыв в src/server/domain/mcp-keys.ts и защищённый revokeMcpKey в src/app/settings/mcp/actions.ts; журналировать выпуск/замену/отзыв с безопасными UUID обращения (FR-005,006, SC-004,006)
- [X] T012 [US3] Обновить src/app/settings/mcp/page.tsx и key-settings.tsx: доверенный endpoint, инструкция Bearer, права/повторный вход, кнопка отзыва, подтверждение и состояния; обновить DESIGN.md (FR-007, SC-007)
- [X] T013 [US3] Проверить служебные логи при успехе/отказе/валидации/ошибке и отсутствие токенов/аргументов/результатов в tests/mcp-access.test.ts, tests/oidc-flow.test.ts; исключить сырой URL MCP в next.config.ts и проверить dev-лог живого сервера (FR-006, SC-006)

## Фаза 6: проверки и документация

- [X] T014 Обновить README.md, .env.example и docs/metamodel.md: настройка offline_access/шифрования, права, отказ, отзыв, ротация/повторный вход, разделение служебного лога и истории
- [X] T015 Выполнить pnpm check, pnpm build, git diff --check и проверку ссылок; результаты в specs/031-mcp-token-access/verification.md
- [ ] T016 Проверить /settings/mcp в браузере по полной матрице DESIGN.md, обе темы, состояния/клавиатура/reduced motion; скриншоты вне Git и отчёт в specs/031-mcp-token-access/verification.md (SC-007)
- [ ] T017 Выполнить корпоративную приёмку authentik: понижение/отзыв групп/disable <=5 минут и самостоятельный MCP после выхода; зафиксировать фактический результат либо недоступность в specs/031-mcp-token-access/verification.md (SC-001,003)
- [X] T018 Выполнить speckit-converge по фактическому коду/поведению; при пробелах добавить задачи в specs/031-mcp-token-access/tasks.md и завершить доступную работу

## Зависимости и стратегия

T001 → T002 → T003 → US1 (T004–007) → US2 (T008–010) → US3 (T011–013) → T014–018. Тесты пишутся до затронутой реализации. T007 нужен для завершения безопасного доступа editor. Исследователь plan работал только на чтение; реализация последовательно одним агентом. Независимые чтения и проверки можно выполнять параллельно, изменения общих файлов — последовательно. Полный минимальный продукт включает все три истории; отдельный частично открытый MCP в эксплуатацию не публикуется.

## Фаза 7: Convergence

- [ ] T019 Проверить reduced motion для /settings/mcp и диалога отзыва в браузере с эмуляцией prefers-reduced-motion; дополнить specs/031-mcp-token-access/verification.md и завершить оставшуюся часть T016 по SC-007, plan: браузерная матрица (partial, MEDIUM)
- [ ] T020 Проверить автономный MCP с корпоративным authentik: реальные группы, понижение/отзыв/disable <=5 минут, выход и повторный вход без замены ключа; дополнить specs/031-mcp-token-access/verification.md и завершить T017 по SC-001, SC-003 (partial, HIGH)


## Точка продолжения

Реализация T001–T015 и сверка T018 выполнены. T016 завершена кроме reduced motion: матрица обеих тем, клавиатура, длинное имя, выпуск/однократный показ, reload, конфликт и успешный отзыв проверены. T017 не выполнена на корпоративном authentik. Converge добавил T019/T020; checklist gate по-прежнему 16/16, повторный implement не получил нужных внешних возможностей: у CUA нет эмуляции prefers-reduced-motion, корпоративное окружение не подключено. Неизменные проверки повторно не запускаются.

Для продолжения сначала выполнить T020 в настроенном корпоративном тестовом окружении (offline_access, группы в UserInfo, стабильный ключ шифрования и две учётные записи), затем T019 в браузере с нужной эмуляцией. После фактических результатов отметить исходные и связанные задачи, обновить verification.md и повторить converge. Непроверенные пункты не отмечены выполненными; функция реализована, полная приёмка остаётся открытой.
