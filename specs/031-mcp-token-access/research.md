# Исследование

## Автономные права

Решение: существующий openid-client, offline_access, refreshTokenGrant и fetchUserInfo(expectedSubject). В authentik userinfo заново вычисляет scope mappings; refresh сам по себе не гарантирует наличие groups в ID token. При отключении пользователя provider tokens отзываются. Политика Atlas — группы; application policy bindings при refresh не переоцениваются, это отдельно указано в ТЗ. Refresh token хранится AES-256-GCM вне каталога, ключ шифрования — окружение. Ротация сохраняется даже при отказе групп или последующей ошибке userinfo. Истёкшее разрешение требует входа.

Альтернативы: права на момент выпуска дают бессрочный доступ после отзыва; требование активного браузера ломает самостоятельный MCP; authentik directory API требует нового привилегированного секрета и сопоставления нестандартного subject.

Источники: [authentik OAuth2](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/), [userinfo](https://github.com/goauthentik/authentik/blob/main/authentik/providers/oauth2/views/userinfo.py), [refresh](https://github.com/goauthentik/authentik/blob/main/authentik/providers/oauth2/views/token.py), [disable](https://github.com/goauthentik/authentik/blob/main/authentik/providers/oauth2/signals.py). Исследовательский агент speckit-plan проверил эти пути.

## Транспорт и авторство

Решение: установленный createMcpHandler, новый сервер на HTTP-запрос, штатный stateless HTTP. GET/DELETE не открывают постоянную сессию. Bearer проверяется до разбора тела; Origin и Host сверяются с ATLAS_ORIGIN, нет permissive CORS. SDK ограничивает тело 4 MiB. Каждая регистрация инструмента явно содержит reader/editor; неподтверждённый пользователь не допускается. Имя агента не используется как автор.

Источник: README и dist/createMcpHandler-*.d.mts установленного SDK 2.4.0; [официальный SDK](https://github.com/modelcontextprotocol/typescript-sdk). Документация веб-сайта SDK оказалась недоступна; использован установленный релиз. Локальные docs Next.js 16.4.6: Route Handlers и Server Actions прочитаны до правок.

## Журнал

Решение: JSON в существующий stdout приложения: request_id, время, user_id/key_id при известном ключе, фиксированная операция, исход и длительность. Предметная история остаётся атомарной и append-only. Ретенция/поиск — ответственность среды эксплуатации. Не хранить отдельную копию каталога или произвольные данные запроса в служебном журнале.
