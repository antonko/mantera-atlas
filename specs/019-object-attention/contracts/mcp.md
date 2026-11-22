# MCP

`create_*` и `update_*` принимают `needs_attention` (boolean) и
`attention_note` (string или null). Пропуск при обновлении сохраняет значения.
`needs_attention: false` снимает отметку и очищает пояснение.
`apply_changes` принимает поля внутри `fields` по той же доменной схеме.
Карточки, списки и история возвращают поля объекта.
`list_*` для объектов и `search_catalog` принимают `attention: "required" | "clear"`.
У `search_catalog` сохраняется обязательный поисковый запрос `q`.
