# Контракт MCP и ключа

POST /api/mcp: Authorization: Bearer atlas_mcp_<43 символа base64url>. Обязательны штатные MCP Content-Type/Accept. Токен не принимается в URL/cookie; cookie редактора не открывает MCP. Origin при наличии должен совпасть с ATLAS_ORIGIN, Host тоже должен быть доверенным. Локальный HTTP — только существующая development-конфигурация. Cache-Control: private, no-store; X-Request-Id — серверный UUID. Ответ 401 с WWW-Authenticate: Bearer для отсутствующего/неверного ключа, 403 для отозванных прав/необходимости входа или чужого Origin, 503 при недоступности проверки. GET/DELETE после авторизации получают штатный 405 stateless SDK; другие методы 405.

Инструменты сохраняют существующие схемы, revision/conflict, лимиты и ошибки. Каждая регистрация требует явного access: reader/editor. Reader-инструменты: все list/get, search_catalog, find_objects_by_external_keys, describe_catalog, plan_changes. Editor: create/update/archive/restore/revert для всех типов и apply_changes. Прямая попытка записи читателем возвращает FORBIDDEN, без вызова доменной мутации.

Server Action revokeMcpKey(expectedId): только действующий reader/editor-сеанс; owner из requireAccess. UUID исходного ключа обязателен; DELETE по owner+id, конфликт 409. Успех не возвращает секрет. generateMcpKey сохраняет прежний контракт и журналирует выпуск/замену; отзыв журналируется после успешного удаления.

Логи MCP_REQUEST (авторизация/HTTP), MCP_TOOL (исполнение), MCP_KEY (жизненный цикл): timestamp, request_id, user_id/key_id при известных, operation, outcome, status и duration_ms. Ни входное тело/параметры, ни ответы, ни произвольные имя агента/URL/заголовки в логи не включаются. Неподдерживаемые операции не отражаются сырым текстом.
