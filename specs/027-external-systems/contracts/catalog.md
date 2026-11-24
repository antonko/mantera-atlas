# Контракт внешних систем

| Поверхность | Каноническое имя |
|---|---|
| Список и карточка | `/external-systems`, `/external-systems/[slug]` |
| Тип объекта | `ExternalSystem` |
| MCP | `list_external_systems` и операции с суффиксом `external_system`, включая `list_external_system_history` |
| Интеграция Service | `integrations[].external_system_id`; в желаемом состоянии `integrations[].external_system` содержит slug |
| Таблица и ключ в формате выгрузки | `external_systems` |

Поля и допустимые связи описаны в [метамодели](../../../docs/metamodel.md).
