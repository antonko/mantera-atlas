# MCP

`/api/mcp` использует тот же Streamable HTTP и формат ошибок, что [MCP инфраструктуры](../../004-infrastructure-mcp/contracts/mcp.md).

Инструменты `list_<plural>`, `get_<singular>`, `create_<singular>`, `update_<singular>`, `archive_<singular>`, `restore_<singular>`, `revert_<singular>`, `list_<singular>_history` доступны для `data_resource/data_resources`, `external_dependency/external_dependencies` и `kubernetes_cluster/kubernetes_clusters`.

- Список принимает `q`, `archive`, `page`, `page_size`, `lifecycle`, `criticality`, `cloud_account_id`, `owner_team_id`, а также `kind` для DataResource и `management` для KubernetesCluster.
- Создание и замена полей используют [модель](../data-model.md). Запись принимает необязательный `comment`. Обновление требует `id` и `expected_revision`. Пропущенный `external_keys` при обновлении сохраняет ключи, явно пустой список их удаляет. Для сохранения площадок при замене передают текущие массивы.
- `get_object_relations` возвращает обе стороны, в том числе `runs_on`, `owned_by`, `hosted_in` и вычисленную ответственность. `find_object_by_external_key` работает по точному глобальному ключу.
- Новые архивные и отсутствующие цели возвращают `INVALID_RELATION`. Ошибки полей возвращают `VALIDATION_ERROR`. Конфликт ключа, slug и revision возвращает действующий код каталога.
