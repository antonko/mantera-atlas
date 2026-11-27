# Модель персонального ключа

`atlas_mcp_keys` — служебная таблица, вне каталога и его экспорта/истории.

| Поле | Ограничение | Смысл |
| --- | --- | --- |
| user_id | uuid PK, FK atlas_users.id ON DELETE CASCADE | Один ключ на пользователя |
| id | uuid NOT NULL UNIQUE, default gen_random_uuid() | Версия для CAS |
| token_hash | text NOT NULL UNIQUE | SHA-256 от полного ключа, исходное значение не хранится |
| created_at | timestamptz NOT NULL default clock_timestamp() | Момент успешного выпуска |

`expires_at` отсутствует. GET возвращает только id/created_at текущего пользователя либо null. Домен проверяет expectedId как UUID либо null. После первого выпуска состояние «есть ключ»; при замене хеш, id и время меняются одной операцией. При конфликте/ошибке состояние не меняется. Выход из сеанса не удаляет ключ.
