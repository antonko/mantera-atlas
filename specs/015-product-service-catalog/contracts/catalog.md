# Контракт каталога продуктов и сервисов

`/products` и `/services` поддерживают поиск, фильтр архива и общую пагинацию.
Карточки используют `/<раздел>/<slug>`, вкладки `?tab=relations` и `?tab=history`,
создание и редактирование открываются в боковых панелях.

MCP использует стандартные инструменты `list_products` / `list_services`,
`get_*`, `create_*`, `update_*`, `archive_*`, `restore_*`, `revert_*`
и `list_*_history` с `product` или `service`. Поиск по ключу и чтение графа
используют общие инструменты `find_object_by_external_key` и `get_object_relations`.

Поля связей Product: `owner_team_id`, `customer_organization_id`.
Поля ссылок Service: `product_id`, `owner_team_id`. Массивы Service:

| Поле | Ключ цели | Атрибуты |
|---|---|---|
| `repositories` | `repository_id` | — |
| `hosts` | `host_id` | `runtime` |
| `clusters` | `kubernetes_cluster_id` | — |
| `data_resources` | `data_resource_id` | `required`, `purpose` |
| `integrations` | `external_dependency_id` | `required`, `purpose`, `protocol` |
| `dependencies` | `depends_on_service_id` | `required`, `purpose`, `protocol` |

Массивы заменяются целиком. При создании пропущенный массив пуст, при
обновлении пропуск сохраняет связи этой роли. Пустой массив снимает все связи
роли. Запрос на обновление требует `expected_revision`. Занятый slug даёт
`SLUG_CONFLICT` с существующей записью. Цель и атрибуты проверяются при записи.
