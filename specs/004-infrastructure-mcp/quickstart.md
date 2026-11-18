# Проверка: MCP инфраструктуры

> С 18.11.2026 универсальные внешние ключи заменяют прежние привязки у всех типов.
> Действующие правила описаны в [метамодели](../../docs/metamodel.md#6-внешние-ключи) и
> [контракте MCP](contracts/mcp.md).

Нужны поднятая база и `pnpm check`. Браузерная часть — список инфраструктуры,
карточка и `/changes`.

1. Создать аккаунт формой на `/infrastructure`. После сохранения открывается
   просмотр, поля на месте после перезагрузки.
2. Вызвать MCP без отдельного клиента SDK. Заголовок имени необязателен.

```sh
curl -s -X POST http://localhost:3000/api/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -H 'x-atlas-agent: demo-agent' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_cloud_accounts","arguments":{}}}'
```

В ответе есть аккаунт из формы. Создание через `create_cloud_account` видно в
списке и в истории как изменение агента `demo-agent`.
3. Повторить создание с тем же slug: второй аккаунт не появляется, ответ
   называет занятый slug.
4. Изменить аккаунт формой и сразу тем же `expected_revision` через
   `update_cloud_account`. Вторая запись не затирает первую.
5. `POST http://localhost:3000/api/v1/cloud-accounts` не меняет каталог.
   `GET /api/v1/openapi` не отдаёт описание API.
6. `GET /api/health` по-прежнему сообщает готовность базы.
7. На `/changes` в фильтре источника нет `api`. Событие формы имеет источник
   `web`, событие MCP — `mcp`.
8. В конституции, ТЗ, метамодели и README канал P0 — формы и MCP, без REST
   каталога. `GET /api/health` и будущий ingest Discovery в ТЗ остаются.
