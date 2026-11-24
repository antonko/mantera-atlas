# Модель данных

`ExternalSystem` использует общие поля объекта, необязательные ссылки на ответственную команду и организацию-владельца. Размещение отсутствует. Правила валидации, ревизий, архива и истории описаны в [метамодели](../../docs/metamodel.md).

`service_integrations.external_system_id` ссылается на `external_systems.id`. Составной ключ `service_id, external_system_id` и атрибуты `required`, `purpose`, `protocol` описывают связь `integrates_with`.
