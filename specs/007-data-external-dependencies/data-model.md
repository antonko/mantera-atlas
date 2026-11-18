# Модель данных

Общие поля, UUID, внешние ключи, ревизии и аудит описаны в [метамодели](../../docs/metamodel.md) §§1–6.

| Объект | Дополнительные поля |
|---|---|
| ExternalDependency | `owner_team_id` — необязательный UUID |
| DataResource | `kind` обязателен: `postgres`, `mysql`, `clickhouse`, `mongodb`, `redis`, `kafka`, `rabbitmq`, `s3`, `opensearch`, `other`. `stack` — до 50 уникальных имён slug с непустой версией до 50 символов. `cloud_scope` — необязательная строка до 2000 символов |
| KubernetesCluster | `management` — необязательно, `managed` или `self-managed`. `stack` и `cloud_scope` как у DataResource |

У DataResource и KubernetesCluster есть необязательные `owner_team_id` и `cloud_account_id`.
У DataResource также есть необязательные `host_id` и `kubernetes_cluster_id`.
Все связи хранятся как FK RESTRICT в строке источника. Из трёх полей размещения
у DataResource заполнено максимум одно. Для DataResource и KubernetesCluster
команда вычисляется из напрямую связанного аккаунта, если нет собственной.

Изменение размещения увеличивает ревизию и отражается в аудите источника и
затронутых целей. Архивация цели сохраняет существующую связь.
Миграция 0005 переносит единственную существующую площадку в строку ресурса и
останавливается при нескольких площадках. Удаление связи внешней зависимости
с аккаунтом записывается отдельным событием.
