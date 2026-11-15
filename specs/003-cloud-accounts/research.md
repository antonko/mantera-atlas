# Исследование

Связи с Team отложены пользователем; остальные технические решения определены.

## Валидация и контракт

**Решение**: добавить требуемый конституцией Zod 4.6.7 как производственную зависимость,
выводить типы через z.infer и JSON Schema через встроенный z.toJSONSchema.
**Причина**: Zod ещё не установлен; Mantine 9 уже экспортирует schemaResolver,
отдельный адаптер форм или конвертер OpenAPI не требуется.
**Альтернативы**: ручные DTO и независимая валидация отклонены как нарушение единой модели.

Схемы, используемые формами, должны быть browser-safe, без импортов PostgreSQL.
URL проверять через Zod и WHATWG URL: только http/https, без username/password.
В DTO даты передавать ISO-строками, чтобы JSON Schema не теряла их представление.
Ограничения refine проверяются runtime и должны поясняться в контракте.

Официальные источники:
- [Zod JSON Schema](https://zod.dev/json-schema)
- [Zod API](https://zod.dev/api)
- [Mantine schemaResolver](https://mantine.dev/form/schema-validation/)

## Локальный запуск

Доступен Node 26.13.1 в установленном nvm, но shell по умолчанию выбрал 26.9.0.
Для проверок использовать фактический Node из engines проекта.
Dev PostgreSQL запущен и healthy. Доступ к Docker требует sandbox escalation.
pnpm 12.21.0 запущен штатным shell launcher; его install.js завершил установку
native binary, после чего обычные `pnpm check` и вложенные scripts работают.
Lockfile сохранён в штатном формате pnpm 12, установлена только zod@4.6.7.

## Защита черновика

**Решение**: Modal Mantine для ссылок и замены черновика, beforeunload для закрытия
документа, Navigation API для Back там, где он доступен.
**Причина**: Next App Router не предоставляет универсального отменяемого beforePopState;
самодельные дополнительные записи истории меняли бы поведение Back.
**Альтернатива**: глобальные history hacks отклонены; ограничение отмечено shortcut и README.
