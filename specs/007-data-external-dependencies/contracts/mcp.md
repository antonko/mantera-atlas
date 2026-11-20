# MCP

`/api/mcp` использует тот же Streamable HTTP и формат ошибок, что [MCP инфраструктуры](../../004-infrastructure-mcp/contracts/mcp.md).

Инструменты `list_<plural>`, `get_<singular>`, `create_<singular>`, `update_<singular>`, `archive_<singular>`, `restore_<singular>`, `revert_<singular>`, `list_<singular>_history` доступны для `data_resource/data_resources`, `external_dependency/external_dependencies` и `kubernetes_cluster/kubernetes_clusters`.

- Юридический владелец ExternalDependency задаётся по `organization_id`. Поле доступно и как фильтр списка. [Контракт организаций](../../013-organizations/contracts/catalog.md).
- Список принимает `q`, `archive`, `page`, `page_size`, `lifecycle`, `criticality`, `owner_team_id`. У DataResource и KubernetesCluster есть фильтр `cloud_account_id`, у DataResource — `kind`, у KubernetesCluster — `management`.
- Создание и замена полей используют [модель](../data-model.md). Запись принимает необязательный `comment`. Обновление требует `id` и `expected_revision`. Пропущенный `external_keys` при обновлении сохраняет ключи, явно пустой список их удаляет. У DataResource передают ровно одно из `cloud_account_id`, `host_id`, `kubernetes_cluster_id` для размещённого ресурса. Чтобы очистить размещение, все три поля можно пропустить или передать как `null`. Массивы из предыдущего контракта заменены UUID. У ExternalDependency поля `cloud_account_id` в аргументах записи, текущей карточке и фильтрах нет. История сохраняет прежние поля. Откат старой версии с несколькими площадками возвращает `INVALID_RELATION`, откат внешней зависимости восстанавливает её текущие поддерживаемые поля.
- `get_object_relations` возвращает обе стороны, в том числе `runs_on`, `owned_by`, `hosted_in` и вычисленную ответственность. `find_object_by_external_key` работает по точному глобальному ключу.
- Новые архивные и отсутствующие цели возвращают `INVALID_RELATION`. Ошибки полей возвращают `VALIDATION_ERROR`. Конфликт ключа, slug и revision возвращает действующий код каталога.
