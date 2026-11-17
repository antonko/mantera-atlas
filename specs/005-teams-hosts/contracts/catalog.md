# Контракт каталогов

## UI

`/teams`, `/hosts` — таблицы; `/new`, `/{slug}`, `/{slug}/edit` — создание, просмотр, редактор. Фильтры обеих таблиц: q, tag, archive=all|active|archived; Host дополнительно kind, lifecycle, criticality, cloud_account_id, owner_team_id, operator_team_id. page=1, page_size=20 (1–100). Пустые фильтры опускаются; применение/сброс возвращает page=1; пагинация сохраняет фильтры. Фильтры команд у серверов относятся к собственным связям, так и подписаны. Поиск включает имя, slug, описание, теги, external_id; у Team контакт, у Host hostname, IP и стек. Ошибка параметров отображается как ошибка, а не пустой результат.

Сохранение — полная замена редактируемых полей, expected_revision обязателен для изменений. Ошибки полей остаются у полей, конфликт показывает текущую версию и черновик. Архивация показывает входящие связи. Выбор связи использует актуальные объекты плюс уже выбранные архивные. Карточки целей показывают обратные списки. Эффективные команды Host показывают источник наследования.

## MCP `/api/mcp`

Для суффиксов team/host: list_teams/list_hosts; get_team/get_host {id}; create_* с полями типа; update_* с id и expected_revision; archive_*, restore_*, revert_* с id, expected_revision и для revert target_revision; list_team_history/list_host_history с id, cursor?, limit?. `get_object_relations` принимает object_type=Team|Host|CloudAccount и id и возвращает входящие/исходящие исходные связи и вычисленные ответственные отдельно.

list_changes расширяет object_type на все три типа. Existing account tools сохраняются. Ошибка — isError и JSON {error:{code,message,issues?,current?,existing?}}. existing включает object_type для ссылки на владельца binding другого типа. Неподтверждённое имя агента в X-Atlas-Agent; аудит origin=mcp. Доменная валидация едина с Actions; неизвестные поля запрещены. Tool list не обещает impact или графики.


Уточнение владельца от 17.11.2026 (заменяет прежние указания о Team): веб-список команд без фильтров, с пагинацией и архивными метками; фильтры MCP остаются. Ввод external_bindings у Team запрещён в общем доменном слое, формы и карточка их не показывают. Старые записи и история сохраняются без перезаписи. Двухколоночная карточка команды — по DESIGN.md и актуальной spec.md.
