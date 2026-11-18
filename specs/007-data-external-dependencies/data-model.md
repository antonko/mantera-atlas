# Модель данных

Общие поля, UUID, внешние ключи, ревизии и аудит описаны в [метамодели](../../docs/metamodel.md) §§1–6.

| Объект | Дополнительные поля |
|---|---|
| ExternalDependency | `owner_team_id`, `cloud_account_id` — необязательные UUID |
| DataResource | `kind` обязателен: `postgres`, `mysql`, `clickhouse`, `mongodb`, `redis`, `kafka`, `rabbitmq`, `s3`, `opensearch`, `other`. `stack` — до 50 уникальных имён slug с непустой версией до 50 символов. `cloud_scope` — необязательная строка до 2000 символов |
| KubernetesCluster | `management` — необязательно, `managed` или `self-managed`. `stack` и `cloud_scope` как у DataResource |

DataResource и KubernetesCluster тоже имеют необязательные `owner_team_id` и `cloud_account_id`. У DataResource есть два массива уникальных UUID `host_ids` и `kubernetes_cluster_ids` (по умолчанию пустые). Связи хранятся в `data_resource_hosts` и `data_resource_clusters` с FK RESTRICT и составным первичным ключом. Аккаунт и массивы площадок взаимоисключающие. Связи с Team и CloudAccount — FK в строке источника.

Для DataResource и KubernetesCluster команда вычисляется из напрямую связанного аккаунта, если не назначена собственная. Архивирование цели сохраняет её существующие связи. Изменение массива площадок увеличивает revision и попадает в аудит источника и историю затронутых целей.
