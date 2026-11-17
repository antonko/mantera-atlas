# Метамодель Atlas P0

**Версия:** 0.27 · **Дата:** 17 ноября 2026 года · соответствует [ТЗ](Atlas_Development_DevOps_Spec_v02.md) v0.27

Проектная детализация полей, связей и хранения по ТЗ, разделы 3–6 и 9. Требования остаются
в ТЗ; здесь — их раскладка в таблицы и ограничения.
При реализации канон — Drizzle-схема `src/server/db` и Zod-схемы `src/server/domain`;
изменение модели правится в коде и в этом документе вместе. Решения, которых нет в ТЗ,
собраны в разделе 11.

**Принцип:** у каждого типа объекта своя таблица, общей таблицы объектов и наследования таблиц нет.
Связь с одной целью у источника — колонка-ссылка, «многие ко многим» — таблица связей.
Чтение по всем типам сразу — через SQL-представления (раздел 9).

**Граница:** каталог описывает только production (ТЗ, раздел 1). Колонки окружения нет ни в одной
таблице; staging, dev и test описываемых систем — только адреса в `links`.

## Статус реализации вертикальных срезов

Срезы [003-cloud-accounts](../specs/003-cloud-accounts/spec.md),
[004-infrastructure-mcp](../specs/004-infrastructure-mcp/spec.md) и
[005-teams-hosts](../specs/005-teams-hosts/spec.md) реализуют CloudAccount, Team и Host,
их ExternalBinding, аудит и SQL-представления. У CloudAccount и Host работают
owner_team_id/operator_team_id, у Host — hosted_in через cloud_account_id.
Агенты работают через MCP. Обратные связи и вычисляемое наследование команд доступны
в карточках; графическая визуализация и impact в текущий срез не входят по решению
пользователя от 16.11.2026. Целевая модель ниже остаётся полной.

## 1. Соглашения

| Что | Правило |
|---|---|
| Идентификатор | `id uuid`, генерируется при создании, неизменяем, сохраняется при переименовании, импорте и экспорте; уникален во всём каталоге, поэтому ссылку «на любой объект» задаёт пара `(object_type, object_id)` |
| `object_type` | Перечисление из девяти типов: `Product`, `Service`, `Repository`, `Host`, `KubernetesCluster`, `DataResource`, `CloudAccount`, `Team`, `ExternalDependency` |
| Slug | `^[a-z0-9]+(-[a-z0-9]+)*$`, до 100 символов; `UNIQUE` в таблице типа, включая архивные; без `/` — участвует в URL. Генерируется из `name` один раз при создании; при смене `name` не пересчитывается, меняется только явно; старый slug не сохраняется. Конфликт со slug архивного объекта сообщает, что объект в архиве |
| Имена | Таблицы и колонки — `snake_case`, таблицы во множественном числе |
| Время | `timestamptz`, UTC |
| Перечисления | Тип `enum` в таблицах ниже — колонка `text`; список значений — константа в коде, из неё Zod-схема, TS-тип и Drizzle `text(..., { enum })`. Enum-типов и `CHECK` в PostgreSQL нет: новое значение — правка кода без миграции; удаление значения требует переименовать данные |
| JSONB | Только для списков внутри одного объекта: `links`, `stack`, оформление схем. Строгая Zod-схема, неизвестные ключи отклоняются |
| URL | Только `http`/`https`, без `user:password@` |
| Внешние ключи | `ON DELETE RESTRICT`; объекты физически не удаляются, только архивируются |
| Секреты | Колонок под секреты нет; свободный текст секретов не содержит по правилу ТЗ |

## 2. Агрегат объекта

Единица записи, ревизии и истории — **объект вместе с тем, чем он владеет**:

| Входит в агрегат | Хранение |
|---|---|
| Собственные поля | Строка таблицы типа |
| Исходящие связи с одной целью | Колонки-ссылки этой строки |
| Исходящие связи «многие ко многим» | Строки таблиц связей, где объект — источник |
| ExternalBinding | Строки `external_bindings` этого объекта |

- Любое изменение агрегата — одна транзакция: проверка `expected_revision`, запись, `revision + 1`, `updated_at`, событие аудита.
- Связь редактируется в форме исходного объекта и в MCP — так же; на карточке цели она только для чтения.
- Удаление связи или binding — удаление строки или `NULL` в колонке; прежнее состояние остаётся в `before` события, вернуть его можно revert.
- Связь на архивный объект можно сохранить, только если она уже есть в текущей ревизии источника; новую связь на архивный объект поставить нельзя. Существующие связи показываются с пометкой «в архиве».
- Обязательных связей в модели нет, поэтому архивация не блокируется входящими связями: подтверждение показывает их список, сами связи остаются у источников.

## 3. Общие колонки таблиц объектов

Есть в каждой из 9 таблиц. В Drizzle — один объект колонок, подставляемый в каждую таблицу; в БД общей таблицы нет.

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK |
| `slug` | text | да | Раздел 1 |
| `name` | text | да | До 200 символов; отображаемое имя, например `SHOP API` |
| `description` | text | нет | Markdown; пустое попадает в обзор качества |
| `lifecycle` | enum | да | `planned`, `active` (по умолчанию), `deprecated`; выведенный из работы объект архивируется |
| `criticality` | enum | нет | `low`, `medium`, `high`, `critical` |
| `links` | jsonb | да | `[{ title, url }]`, по умолчанию `[]`; документация, дашборды, staging-адреса, Swagger, pipeline. Связей и объектов не создаёт. Production-объекты внешних систем — в `external_bindings` |
| `revision` | int | да | С 1; optimistic locking, ETag = ревизия |
| `created_at`, `updated_at` | timestamptz | да | `updated_at` — для «давно не обновлявшихся» |
| `archived_at` | timestamptz | нет | `null` — активен |

Форма не показывает `lifecycle` и `criticality` у Team и `criticality` у Repository: колонки общие, но для этих типов смысла не имеют.

## 4. Таблицы объектов: собственные колонки

Колонки, кроме отмеченных, необязательны, чтобы черновая запись сохранялась. Колонки-ссылки — в разделе 5.

| Таблица (тип) | Колонка | Тип | Обяз. | Значения и правило |
|---|---|---|---|---|
| `products` (`Product`) | — | | | Только общие колонки и ссылки на команды |
| `services` (`Service`) | `kind` | enum | нет | `api`, `frontend`, `worker`, `job`, `other` |
| | `stack` | jsonb | да | Стек production-версии сервиса: `node 22`, `next 15`; формат ниже |
| `repositories` (`Repository`) | `url` | text | да | Web-URL; перед записью нормализуется: хост в нижнем регистре, без `.git` и завершающего `/`. `UNIQUE` — защита от дублей при повторном прогоне агента |
| | `kind` | enum | нет | `application`, `infrastructure`, `gitops` |
| | `default_branch` | text | нет | |
| `hosts` (`Host`) | `kind` | enum | нет | `vm`, `bare-metal` |
| | `hostname` | text | нет | Поиск; до 500 символов |
| | `ip_addresses` | inet[] | да | По умолчанию `{}`; до 100 IPv4/IPv6 без CIDR и дублей после канонизации; поиск |
| | `stack` | jsonb | да | ОС и системное ПО: `ubuntu 24.04`, `docker 27` |
| | `cloud_scope` | text | нет | Папка/проект/VPC/подсеть строкой, если нужно различить ресурсы внутри аккаунта |
| `kubernetes_clusters` (`KubernetesCluster`) | `management` | enum | нет | `managed`, `self-managed` |
| | `stack` | jsonb | да | Версия Kubernetes и ключевых компонентов: `kubernetes 1.31`, `cilium 1.16` |
| | `cloud_scope` | text | нет | Как у `hosts` |
| `data_resources` (`DataResource`) | `kind` | enum | да | Движок: `postgres`, `mysql`, `clickhouse`, `mongodb`, `redis`, `kafka`, `rabbitmq`, `s3`, `opensearch`, `other`; вложенных объектов не порождает |
| | `stack` | jsonb | да | Версия движка и расширения: `postgres 16.4`, `postgis 3.4` |
| | `cloud_scope` | text | нет | Как у `hosts` |
| `cloud_accounts` (`CloudAccount`) | `provider` | enum | да | `yandex-cloud`, `selectel`, `timeweb`, `other` — собственная серверная, colocation и иные площадки |
| | `account_identifier` | text | нет | ID облака / аккаунта или логин; до 500 символов, без уникальности и автоматического создания ExternalBinding |
| | `billing_entity` | text | нет | Юрлицо-плательщик, свободный текст до 500 символов; отдельной сущности не создаёт |
| `teams` (`Team`) | `contact` | text | нет | Канал или адрес команды, до 500 символов; состав и роли не моделируются |
| `external_dependencies` (`ExternalDependency`) | — | | | Только общие колонки и ссылки; внутреннее устройство не моделируется |

`stack` — то, на чём построен объект, списком `[{ name, version }]`, по умолчанию `[]`:

| Поле | Правило |
|---|---|
| `name` | Обязательно; slug-формат (`node`, `next`, `ubuntu`, `postgres`); не повторяется в списке. Словаря нет — любое имя |
| `version` | Обязательно; свободная строка до 50 символов: `22.11.0`, `24.04 LTS`, `16` |

До 50 компонентов в списке; непустая version. Для Host cloud_scope — до 2000 символов.

Порядок элементов сохраняется и показывается на карточке. Поиск находит объект по `name` и по паре `name version`.

`shortcut: инфраструктурный Repository (Terraform, Ansible) связи в графе не имеет и указывается в links Host, KubernetesCluster или CloudAccount, ввести связь при реальной потребности`.

## 5. Связи

Допустимые пары и кардинальность задаёт сама схема: колонки нужной связи нет у недопустимого типа источника, а внешний ключ ведёт только в таблицу допустимой цели.

| Связь | Источник → цель | Хранение | У источника |
|---|---|---|---|
| `part_of` | Service → Product | `services.product_id` | 0..1 |
| `hosted_in` | Host, KubernetesCluster, DataResource, ExternalDependency → CloudAccount | `cloud_account_id` в `hosts`, `kubernetes_clusters`, `data_resources`, `external_dependencies` | 0..1 |
| `owned_by` | Product, Service, Host, KubernetesCluster, DataResource, CloudAccount, ExternalDependency → Team | `owner_team_id` в таблицах этих типов | 0..1 |
| `operated_by` | Product, Service, Host, KubernetesCluster, DataResource, CloudAccount → Team | `operator_team_id` в таблицах этих типов | 0..1 |
| `depends_on` | Service → Service | `service_dependencies` | 0..n |
| `integrates_with` | Service → ExternalDependency | `service_integrations` | 0..n |
| `source_in` | Service → Repository | `service_repositories` | 0..n |
| `runs_on` | Service → Host | `service_hosts` | 0..n |
| `runs_on` | Service → KubernetesCluster | `service_clusters` | 0..n |
| `uses` | Service → DataResource | `service_data_resources` | 0..n |
| `runs_on` | DataResource → Host | `data_resource_hosts` | 0..n |
| `runs_on` | DataResource → KubernetesCluster | `data_resource_clusters` | 0..n |

`hosted_in` у ExternalDependency — только для сервиса этого аккаунта (Postbox), не для чужой системы вроде OPERA.
`runs_on` у DataResource — только для самостоятельно развёрнутого ресурса; управляемому достаточно `hosted_in`.
`runs_on` у Service — только production-площадки; один Service на нескольких Host или в нескольких кластерах — несколько строк, а не несколько объектов.

Таблицы связей: составной PK исключает дубли, обе колонки — внешние ключи `ON DELETE RESTRICT` (раздел 1). Строки принадлежат агрегату источника: добавляются и удаляются только его записью; архивация цели строку не трогает (раздел 2).

| Таблица | Колонки | Ограничения |
|---|---|---|
| `service_dependencies` | `service_id`, `depends_on_service_id`, `required`, `purpose`, `protocol` | PK `(service_id, depends_on_service_id)`; `CHECK (service_id <> depends_on_service_id)`; циклы допустимы |
| `service_integrations` | `service_id`, `external_dependency_id`, `required`, `purpose`, `protocol` | PK по паре |
| `service_repositories` | `service_id`, `repository_id` | PK по паре; один Repository может быть у нескольких Service |
| `service_hosts` | `service_id`, `host_id`, `runtime` | PK по паре; FK на `services` и `hosts` |
| `service_clusters` | `service_id`, `kubernetes_cluster_id` | PK по паре; FK на `services` и `kubernetes_clusters`; runtime всегда `kubernetes`, колонки нет |
| `service_data_resources` | `service_id`, `data_resource_id`, `required`, `purpose` | PK по паре; FK на `services` и `data_resources`; один DataResource может использоваться несколькими Service |
| `data_resource_hosts` | `data_resource_id`, `host_id` | PK по паре |
| `data_resource_clusters` | `data_resource_id`, `kubernetes_cluster_id` | PK по паре |

Атрибуты связей:

| Колонка | Тип | Правило |
|---|---|---|
| `required` | boolean | `true` — обязательная, `false` — optional, `NULL` — неизвестно; impact различает все три |
| `purpose` | text | Зачем нужна связь |
| `protocol` | text | `http`, `grpc`, `amqp`… — свободная строка |
| `runtime` | enum | Только `service_hosts`, необязательно: `docker`, `swarm`, `vm-native`, `other`; `NULL` — неизвестно. Kubernetes на Host не указывается: самостоятельно развёрнутый кластер — объект `KubernetesCluster` |

## 6. ExternalBinding

Таблица `external_bindings` — ссылка объекта на production-объект внешней системы, часть агрегата объекта. Team внешних привязок не имеет: ввод в формах и MCP запрещён. Старые записи и снимки истории сохраняются для совместимости, в карточке и редакторе команд не показываются и при изменении команды не перезаписываются.

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK |
| `object_type`, `object_id` | enum, uuid | да | Владелец; существование проверяет доменный сервис (внешнего ключа на «любую» таблицу нет) |
| `system` | enum | да | `gitlab`, `argocd`, `kubernetes` и значения `provider` (раздел 4), включая `other`; в коде собирается из константы провайдеров |
| `kind` | enum | нет | Вид внешнего объекта; список на каждую `system` в коде: `argocd` — `Application`; `kubernetes` — `Deployment`, `StatefulSet`; `gitlab` — `project`; провайдеры — `account`, `cloud`, `vm`, `cluster`, `database`, `bucket` |
| `scope` | text | нет | Где ID уникален; формат на каждую `system` задан в Zod, значения — имена из внешней системы, а не slug Atlas: `kubernetes` — `<имя кластера>/<namespace>`, `argocd` — имя инстанса |
| `external_id` | text | да | Стабильный ID или имя во внешней системе; для Kubernetes — имя объекта, а не UID, который меняется при пересоздании |
| `url` | text | нет | Ссылка на карточке |

`UNIQUE NULLS NOT DISTINCT (system, kind, scope, external_id)`: внешний объект привязан не больше чем к одному объекту Atlas — на этом в P1 строится сопоставление Discovery. Попытка занять привязку другого объекта возвращает конфликт со ссылкой на владельца. Индекс по `(object_type, object_id)`.

Workload Kubernetes (`Deployment`, `StatefulSet`) и Argo CD Application привязываются к `Service`: сами они объектами Atlas не являются. Service, работающий в нескольких production-кластерах, имеет по привязке на каждый. Staging-объекты внешних систем не привязываются — их адреса хранятся в `links`.

Примеры: Argo CD — `argocd / Application / argocd-main / shop-api` у Service `shop-api`; Kubernetes — `kubernetes / Deployment / yc-k8s-prod/shop / shop-api` у того же Service; GitLab — `gitlab / project / — / shop/shop-api` у Repository; Yandex Cloud — `yandex-cloud / cloud / — / <cloud_id>` у CloudAccount (ресурсы лежат в облаке, платёжный аккаунт — другая сущность); Selectel — `selectel / account / — / <номер аккаунта>`.

## 7. Схема объекта

Состав узлов не хранится — его вычисляет рецепт типа (ТЗ, раздел 6). Хранится только оформление. Таблицы называются `diagrams*`, чтобы не путать со SQL-представлениями.

`diagrams` — не больше одной на объект, создаётся при первом сохранении; до этого — авторазмещение ELK. У Team и Repository схемы нет.

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK, он же `diagram_id` в аудите |
| `object_id` | uuid | да | Центр схемы; `UNIQUE` — одна схема на объект; тип находится по UUID в `catalog_objects` |
| `viewport` | jsonb | да | `{ x, y, zoom }` |
| `settings` | jsonb | да | Тема, режим прокладки линий, сетка, видимость подписей |
| `revision`, `created_at`, `updated_at` | | да | Сохранение схемы — одна ревизия |

`diagram_nodes` — PK `(diagram_id, node_key)`:

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `diagram_id` | uuid | да | FK `diagrams` |
| `node_key` | text | да | `object:<object_id>`, `group:<uuid>`, `note:<uuid>` |
| `kind` | enum | да | `object` — объект каталога; `group` — группа или контейнер; `note` — декоративная пометка |
| `object_id` | uuid | для `object` | Совпадает с UUID в `node_key`, проверяет Zod; у `group`/`note` — `NULL` |
| `parent_key` | text | нет | Группа, в которую вложен узел |
| `x`, `y` | double | да | |
| `width`, `height` | double | нет | `NULL` — размер по умолчанию |
| `z_index` | int | да | По умолчанию 0 |
| `label` | text | нет | Только `group`/`note`; имя объекта берётся из каталога |
| `style` | jsonb | да | Цвет, рамка, свёрнутость группы |

`diagram_edges` — PK `(diagram_id, edge_key)`:

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `diagram_id` | uuid | да | FK `diagrams` |
| `edge_key` | text | да | `<relation_type>:<source_id>:<target_id>` — например `runs_on:<service_id>:<host_id>`, `uses:<service_id>:<data_resource_id>`; `note:<uuid>`. UUID уникальны во всём каталоге, поэтому `runs_on` на Host и на KubernetesCluster не пересекаются |
| `kind` | enum | да | `relation` — связь каталога; `annotation` — декоративная стрелка |
| `source_key`, `target_key` | text | для `annotation` | `node_key` концов; у `relation` концы берутся из графа |
| `label` | text | нет | Подпись на полотне, не меняет связь; runtime показывается из графа |
| `routing` | enum | да | `auto`, `manual` |
| `waypoints` | jsonb | да | `[{ x, y }]`, по умолчанию `[]` |
| `style` | jsonb | да | Тип линии, стрелки, цвет |

Сохранение заменяет набор узлов и рёбер схемы тем, что есть на полотне. Узлы и рёбра, которых больше нет в рецепте, не отображаются и удаляются при следующем сохранении; вернувшийся в рецепт объект размещается автоматически, не сдвигая сохранённые. Undo/redo живёт в клиенте и не хранится.

## 8. Аудит

Таблица `audit_events`, append-only. Одно событие — изменение одного агрегата или одной схемы; все события одного вызова доменного сервиса пишутся в той же транзакции, что и изменение, и делят `transaction_id`. Отдельной таблицы транзакций нет.

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `event_id` | uuid | да | PK |
| `seq` | bigint identity | да | Стабильный порядок и курсор пагинации `/changes` |
| `occurred_at` | timestamptz | да | |
| `transaction_id` | uuid | да | Группировка массовых изменений |
| `object_type`, `object_id` | enum, uuid | для объекта | Чей агрегат изменён |
| `diagram_id` | uuid | для схемы | Сохранение схемы не создаёт событий на объекты: `object_*` пусты |
| `related_object_ids` | uuid[] | да | Цели добавленных, изменённых и удалённых связей — событие видно и в их истории; по умолчанию `{}` |
| `action` | enum | да | `create`, `update`, `archive`, `restore` («вернуть из архива»), `revert` («откатить к версии N») |
| `origin` | enum | да | `web`, `mcp`, `import`; уже записанный `api` остаётся читаемым и новыми изменениями не ставится; `discovery` зарезервирован для P1 |
| `actor_kind` | enum | да | Вычисляется доменным сервисом из `origin` и из запроса не принимается: `web` — `anonymous`; `mcp` — `agent`; `import` — `system` (seed и импорт) |
| `actor_label` | text | нет | Неподтверждённая подпись; имя агента; `seed` |
| `comment` | text | нет | Необязательный комментарий при сохранении |
| `revision` | int | да | Ревизия объекта или схемы после изменения |
| `reverted_to_revision` | int | для `revert` | Какую версию вернули. Revert — обновление по общим правилам: проверяет актуальную ревизию, а связь на архивный объект допускает, только если она есть в текущей ревизии (раздел 2) |
| `changed_fields` | text[] | да | Колонки и виды связей, например `stack`, `runs_on`, `depends_on` |
| `before`, `after` | jsonb | нет | Полный снимок агрегата: поля, связи с атрибутами, binding; для схемы — с узлами и рёбрами. `before` пуст у `create` |

`CHECK`: заполнены либо `object_type` и `object_id`, либо `diagram_id`. Индексы по `seq`, `(object_type, object_id)`, `diagram_id`, `transaction_id`, GIN по `related_object_ids`.

## 9. SQL-представления

Только чтение, создаются миграцией. Новая таблица объекта или связи — правка обоих представлений в той же миграции.

| Представление | Колонки | Для чего |
|---|---|---|
| `catalog_objects` | `object_type`, общие колонки раздела 3, `search_text` (hostname, IP, URL репозитория, `stack`, `external_id` привязок) | Поиск `Cmd/Ctrl+K`, обзор качества, проверка ссылок «на любой объект», журнал |
| `graph_edges` | `relation_type`, `source_type`, `source_id`, `target_type`, `target_id`, `required`, `purpose`, `protocol`, `runtime` | Связи в обе стороны на карточке, рецепты схем, impact, обзор качества |

Оба — `UNION ALL` по таблицам объектов и связей; колонки-ссылки попадают в `graph_edges` строками, где ссылка не `NULL`. Атрибут, которого нет у таблицы, — `NULL`; `runtime` берётся из `service_hosts`, у строк `service_clusters` — константа `kubernetes`. Всё содержимое `graph_edges` — исходные связи; выведенных рёбер нет.

## 10. Вычисляется, не хранится

| Что | Правило |
|---|---|
| Ответственные Service | Если нет ни своего владельца, ни эксплуатанта — оба берутся у Product |
| Ответственные Host, KubernetesCluster, DataResource | Если нет ни своего владельца, ни эксплуатанта — оба берутся у CloudAccount |
| Наследование на карточке | Карточка показывает источник наследования |
| Эффективный эксплуатант | `operator_team_id`, иначе эффективный владелец |
| Impact | Обход от отказавшего объекта по направлениям из таблицы ниже, с путями, силой пути, частичным размещением и ответственными |
| Состав схемы | Рецепт типа центрального объекта |
| Обзор качества | Без своей и унаследованной команды — только типы с `owner_team_id`/`operator_team_id`; без `description`; Service с `lifecycle = active` без `runs_on`; старый `updated_at`; Host/KubernetesCluster без `cloud_account_id`; DataResource без `cloud_account_id` и без `runs_on`. Строится из `catalog_objects` и `graph_edges` |

Направления обхода impact:

| От затронутого | По связи | К |
|---|---|---|
| CloudAccount | `hosted_in`, обратно | Host, KubernetesCluster, DataResource, ExternalDependency |
| Host, KubernetesCluster | `runs_on`, обратно | Service, DataResource |
| DataResource | `uses`, обратно | Service |
| ExternalDependency | `integrates_with`, обратно | Service |
| Service | `depends_on`, обратно | Service, которые от него зависят |
| Service | `part_of`, вперёд | Product |

Правила обхода:

- Участвуют только неархивные объекты. Product — итоговый узел, от него обход не продолжается; Team в обход не входит.
- Каждый объект попадает в результат один раз, поэтому циклы `depends_on` и повторные пути не зацикливают обход. Для объекта сохраняется путь — цепочка связей от отказавшего объекта.
- **Сила пути:** если на пути есть связь с `required = false` — «через optional»; иначе если есть `required IS NULL` — «неизвестно»; иначе — «обязательная». Связи без атрибута `required` (`hosted_in`, `runs_on`, `part_of`) путь не ослабляют. Объект, достижимый несколькими путями, показывается с самым сильным, при равной силе — с кратчайшим.
- **Частичное размещение:** Service или DataResource, затронутый по `runs_on`, у которого есть неархивные `runs_on` на площадки вне затронутых, получает пометку «есть площадки вне отказа» с числом затронутых и всех площадок. Это не меняет силу пути и не исключает объект из результата: Atlas показывает потенциальное влияние и не делает вывода о доступности.
- Ответственные в результате: эффективный эксплуатант отказавшего объекта и эффективные владельцы затронутых Service и Product.

Экспорт JSON: `{ format_version, exported_at, objects: { products, services, repositories, hosts, kubernetes_clusters, data_resources, cloud_accounts, teams, external_dependencies }, relations: { service_dependencies, service_integrations, service_repositories, service_hosts, service_clusters, service_data_resources, data_resource_hosts, data_resource_clusters }, external_bindings, diagrams }`; ссылки с одной целью — колонками внутри объектов, атрибуты связей — полями строк `relations`, у `diagrams` вложены `nodes` и `edges`. Аудит не экспортируется.

Импорт — только в пустой каталог, иначе ошибка без изменений. Он идёт через доменный сервис с `origin = import`, одной транзакцией, и сохраняет UUID; UUID проверяется на уникальность по всем типам. Ссылки-колонки между типами не образуют циклов, поэтому объекты вставляются сразу со ссылками в порядке Team → CloudAccount → Product, Repository → ExternalDependency, Host, KubernetesCluster, DataResource → Service, затем строки таблиц связей и binding, затем схемы. После вставки на каждый агрегат пишется одно событие `create` с полным снимком; `revision` начинается с 1.

P1 добавит миграциями `sources`, `observations`, `discovery_runs`, `discovery_issues`; в P0 их и заготовок под них нет. Scope источника (кластеры, namespaces, аккаунты, метки) — конфигурация `sources`; объекты вне production-scope в каталог и наблюдения не попадают.

## 11. Решения вне ТЗ и неоднозначности

| # | Место в ТЗ | Вопрос | Принято здесь |
|---|---|---|---|
| 1 | 3.2 | Product у Service необязателен | `services.product_id` может быть `NULL` |
| 2 | 3.3 | Кардинальность `part_of` не задана | 0..1 — однозначный drill-down и хлебные крошки |
| 3 | 3.2 | Где хранить runtime, если площадок несколько | Колонка `service_hosts.runtime`; у `service_clusters` колонки нет — всегда `kubernetes`. Сочетание runtime с типом площадки обеспечивает схема, отдельная проверка не нужна |
| 4 | 1, 3.2 | Как указать staging, если окружений нет | Только `links`; поля `staging_url` нет; `external_bindings` — только production-объекты внешних систем |
| 5 | 3.2 | Что значит «без своей команды» при наследовании | Нет ни владельца, ни эксплуатанта; иначе наследования нет |
| 6 | 3.1 | Значения `lifecycle` и `criticality` не заданы | Раздел 3; отдельного `retired` нет — выведенный из работы объект архивируется |
| 7 | 3.2 | Значения `kind` у Service, Repository, Host не заданы | Раздел 4; новые значения, как и runtime, — правкой константы в коде |
| 8 | 3.1 | Где хранить ссылку на «любой объект» без общей таблицы | Пара `(object_type, object_id)` без внешнего ключа; существование проверяет доменный сервис, физического удаления нет |
| 9 | 3.1, 5 | Чем владеет связь при истории без собственного ID | Исходным объектом: связь редактируется его формой и пишется в его событие; цель видит событие через `related_object_ids` |
| 10 | 3.1 | Пересчитывается ли slug при переименовании | Нет, меняется только явно (раздел 1) |
| 11 | 4 | Архивация объекта со входящими связями | Не блокируется: обязательных связей нет, подтверждение показывает список (раздел 2) |
| 12 | 6 | Направление обхода impact, сила пути, частичное размещение, архивные объекты | Раздел 10; у `runs_on` и `hosted_in` атрибута `required` нет |
| 13 | 6 | Порядок и семантика импорта | Только в пустой каталог, одна транзакция (раздел 10) |
| 14 | 8 | Что считать «активным Service без `runs_on`» в обзоре качества | `lifecycle = active`, не в архиве, ни одной строки `service_hosts` и `service_clusters` |


## Удаление тегов — решение владельца от 17.11.2026

Теги не входят в общие поля ни одного типа. Формы, списки, схемы Zod/MCP,
поиск и фильтры не поддерживают `tags` / `tag`; передача этих полей отклоняется.
Столбцов тегов нет. `catalog_objects` также не содержит тегов в полях или поисковом тексте.
По явному решению владельца на этапе разработки старый аудит локальной dev-БД
очищен, а цепочка миграций заменена актуальной `0000_baseline.sql`.
Существующие объекты сохранены; функция истории новых изменений и revision check
продолжают действовать. Поддержка старых snapshots и прежней цепочки не требуется.
