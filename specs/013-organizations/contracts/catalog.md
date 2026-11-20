# Веб и MCP

- Веб — `/organizations`, `/organizations/new`, `/organizations/{slug}`; вкладки «Обзор», «Связи», «История». Сведения редактируются в боковой панели; входящая связь редактируется в карточке источника.
- MCP — `list_organizations` (поиск `q`, `archive=all|active|archived`, `page`, `page_size`), `get_organization`, `create_organization`, `update_organization`, `archive_organization`, `restore_organization`, `revert_organization`, `list_organization_history`. Запись принимает `comment`, изменение требует `expected_revision`, откат получает также `target_revision`. При обновлении пропущенные `external_keys` сохраняются.
- `organization_id` входит в создание, полную замену полей и чтение Team, CloudAccount и ExternalDependency. Пропущенное поле и `null` означают отсутствие связи. `list_teams` и `list_external_dependencies` принимают фильтр `organization_id`. Список аккаунтов сохраняет параметры пагинации.
- `billing_entity` удалено из чтения, записи и истории CloudAccount.
- `get_object_relations`, `list_changes` и `find_object_by_external_key` учитывают Organization. Ошибки дубликата, архивной цели и ревизии возвращаются как существующие ошибки MCP.
