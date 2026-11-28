# Модель данных

## atlas_mcp_grants

Одна служебная строка на atlas_users.id (PK/FK ON DELETE CASCADE). Поля: refresh_token_encrypted (nullable text), access_level (nullable reader/editor), rights_valid_until (timestamptz), decision_seq (bigint). Полный provider token доступен лишь в памяти auth-адаптера; AES-GCM хранит версию/nonce/tag/ciphertext, AAD — постоянная identity. Это не объект каталога и не входит в экспорт/аудит.

Переходы: подтверждённый SSO обновляет зашифрованное разрешение/роль по возрастающему decision_seq; просроченное решение обновляется с FOR UPDATE. Ротация сохраняется до завершения обработки отказа групп. invalid_grant очищает разрешение; временная ошибка не продлевает старый доступ. Новый вход восстанавливает разрешение. Выход из веб-сеанса его не удаляет.

## atlas_mcp_keys

Существующая схема без срока. Отзыв DELETE WHERE user_id AND id даёт CAS, замена прежняя. Поиск по token_hash соединяет atlas_users и проверяет issuer настроенного провайдера. Перед выдачей разрешения ключ проверяется повторно, чтобы отзыв во время refresh не дал новый допуск.

## audit_events

Схема прежняя: новые MCP-события origin=mcp, actor_kind=user, actor_user_id и actor_label подтверждённого владельца. Старые agent-события остаются как были. Хранилище уже допускает сочетание user/mcp, миграция истории не нужна.
