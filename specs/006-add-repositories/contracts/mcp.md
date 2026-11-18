# MCP и веб

Веб-маршруты `/repositories`, `/repositories/new`, `/repositories/{slug}`,
`/repositories/{slug}/edit`.

Инструменты `list_repositories`, `get_repository`, `create_repository`,
`update_repository`, `archive_repository`, `restore_repository`,
`revert_repository`, `list_repository_history` используют формат соседних
типов. Изменение требует `id` и `expected_revision`, откат также требует
`target_revision`. Список принимает `q`, `kind`, `archive`, `page` и
`page_size`. Дубликат URL возвращает `REPOSITORY_URL_CONFLICT` с объектом.
`find_object_by_external_key` и `list_changes` поддерживают Repository.
