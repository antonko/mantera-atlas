# Метамодель Atlas P0

Проектная детализация полей, связей и хранения по [ТЗ](Atlas_Development_DevOps_Spec_v02.md)
v0.20, разделы 3–6 и 9. Требования остаются в ТЗ; здесь — их раскладка в таблицы и ограничения.
При реализации канон — Drizzle-схема `src/server/db` и Zod-схемы `src/server/domain`;
изменение модели правится в коде и в этом документе вместе. Решения, которых нет в ТЗ,
собраны в разделе 11.

**Принцип:** у каждого типа объекта своя таблица, общей таблицы объектов и наследования таблиц нет.
Связь с одной целью у источника — колонка-ссылка, «многие ко многим» — таблица связей.
Чтение по всем типам сразу — через SQL-представления (раздел 9).

## 1. Соглашения

| Что | Правило |
|---|---|
| Идентификатор | `id uuid`, генерируется при создании, неизменяем, сохраняется при переименовании, импорте и экспорте; уникален во всём каталоге, поэтому ссылку «на любой объект» задаёт пара `(object_type, object_id)` |
| `object_type` | Перечисление: `Product`, `Service`, `Deployment`, `Repository`, `Host`, `KubernetesCluster`, `DataResource`, `CloudAccount`, `Team`, `ExternalDependency` |
| Slug | `^[a-z0-9]+(-[a-z0-9]+)*$`, до 100 символов; `UNIQUE` в таблице типа, включая архивные; при переименовании старый slug не сохраняется; без `/` — участвует в URL |
| Имена | Таблицы и колонки — `snake_case`, таблицы во множественном числе |
| Время | `timestamptz`, UTC |
| Перечисления | Тип `enum` в таблицах ниже — колонка `text`; список значений — константа в коде, из неё Zod-схема, TS-тип и Drizzle `text(..., { enum })`. Enum-типов и `CHECK` в PostgreSQL нет: новое значение — правка кода без миграции; удаление значения требует переименовать данные |
| JSONB | Только для списков внутри одного объекта: `links`, `delivery_methods`, `stack`, оформление схем. Строгая Zod-схема, неизвестные ключи отклоняются |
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
- Связь редактируется в форме исходного объекта, REST и MCP — так же; на карточке цели она только для чтения.
- Удаление связи или binding — удаление строки или `NULL` в колонке; прежнее состояние остаётся в `before` события, вернуть его можно revert.
- Новая связь на архивный объект запрещена; существующие сохраняются и показываются с пометкой «в архиве».

## 3. Общие колонки таблиц объектов

Есть в каждой из 10 таблиц. В Drizzle — один объект колонок, подставляемый в каждую таблицу; в БД общей таблицы нет.

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK |
| `slug` | text | да | По умолчанию из `name` |
| `name` | text | да | До 200 символов; отображаемое имя, например `shop-api/prod` |
| `description` | text | нет | Markdown; пустое попадает в обзор качества |
| `lifecycle` | enum | да | `planned`, `active` (по умолчанию), `deprecated`, `retired` |
| `criticality` | enum | нет | `low`, `medium`, `high`, `critical` |
| `tags` | text[] | да | По умолчанию `{}`; slug-формат, без дублей, до 20 |
| `links` | jsonb | да | `[{ title, url }]`, по умолчанию `[]`; документация, дашборды. Объекты внешних систем — в `external_bindings` |
| `revision` | int | да | С 1; optimistic locking, ETag = ревизия |
| `created_at`, `updated_at` | timestamptz | да | `updated_at` — для «давно не обновлявшихся» |
| `archived_at` | timestamptz | нет | `null` — активен |

## 4. Таблицы объектов: собственные колонки

Колонки, кроме отмеченных, необязательны, чтобы черновая запись сохранялась. Колонки-ссылки — в разделе 5.

| Таблица (тип) | Колонка | Тип | Обяз. | Значения и правило |
|---|---|---|---|---|
| `products` (`Product`) | — | | | Только общие колонки и ссылки на команды |
| `services` (`Service`) | `kind` | enum | нет | `api`, `frontend`, `worker`, `job`, `other` |
| | `stack` | jsonb | да | Версии платформы и фреймворков: `node 22`, `next 15`; формат ниже |
| `deployments` (`Deployment`) | `environment` | enum | да | `prod`, `staging`, `dev`, `test`; по нему выводится `depends_on` между Deployment |
| | `runtime` | enum | нет | `kubernetes`, `docker`, `swarm`, `vm-native`, `other` |
| | `delivery_methods` | jsonb | да | `[{ method, status }]`, по умолчанию `[]`. `method`: `argocd`, `gitlab-ci`, `ssh-script`, `manual`, `none`, `unknown`; `status`: `active`, `legacy`. Метод не повторяется; `none` и `unknown` только одни. Пусто или `unknown` — в обзор качества |
| `repositories` (`Repository`) | `url` | text | да | Web-URL; `UNIQUE` — защита от дублей при повторном прогоне агента |
| | `kind` | enum | нет | `application`, `infrastructure`, `gitops` |
| | `default_branch` | text | нет | |
| `hosts` (`Host`) | `kind` | enum | нет | `vm`, `bare-metal` |
| | `hostname` | text | нет | Поиск |
| | `ip_addresses` | inet[] | да | По умолчанию `{}`; без дублей; поиск |
| | `stack` | jsonb | да | ОС и системное ПО: `ubuntu 24.04`, `docker 27` |
| | `cloud_scope` | text | нет | Папка/проект/VPC/подсеть строкой, если нужно различить ресурсы внутри аккаунта |
| `kubernetes_clusters` (`KubernetesCluster`) | `management` | enum | нет | `managed`, `self-managed` |
| | `stack` | jsonb | да | Версия Kubernetes и ключевых компонентов: `kubernetes 1.31`, `cilium 1.16` |
| | `cloud_scope` | text | нет | Как у `hosts` |
| `data_resources` (`DataResource`) | `kind` | enum | да | `postgres`, `redis`, `queue`, `s3`; вложенных объектов не порождает |
| | `stack` | jsonb | да | Движок и расширения: `postgres 16.4`, `postgis 3.4` |
| | `cloud_scope` | text | нет | Как у `hosts` |
| `cloud_accounts` (`CloudAccount`) | `provider` | enum | да | `yandex-cloud`, `selectel`, `timeweb`; внешний ID аккаунта — в `external_bindings` |
| `teams` (`Team`) | `contact` | text | нет | Канал или адрес команды; состав и роли не моделируются |
| `external_dependencies` (`ExternalDependency`) | — | | | Только общие колонки и ссылки; внутреннее устройство не моделируется |

`stack` — то, на чём построен объект, списком `[{ name, version }]`, по умолчанию `[]`:

| Поле | Правило |
|---|---|
| `name` | Обязательно; slug-формат (`node`, `next`, `ubuntu`, `postgres`); не повторяется в списке. Словаря нет — любое имя |
| `version` | Обязательно; свободная строка до 50 символов: `22.11.0`, `24.04 LTS`, `16` |

Порядок элементов сохраняется и показывается на карточке. Поиск находит объект по `name` и по паре `name version`.

## 5. Связи

Допустимые пары и кардинальность задаёт сама схема: колонки нужной связи нет у недопустимого типа источника, а внешний ключ ведёт только в таблицу допустимой цели.

| Связь | Источник → цель | Хранение | У источника |
|---|---|---|---|
| `instance_of` | Deployment → Service | `deployments.service_id` NOT NULL | ровно 1 |
| `part_of` | Service → Product | `services.product_id` | 0..1 |
| `hosted_in` | Host, KubernetesCluster, DataResource, ExternalDependency → CloudAccount | `cloud_account_id` в `hosts`, `kubernetes_clusters`, `data_resources`, `external_dependencies` | 0..1 |
| `owned_by` | Product, Service, Host, KubernetesCluster, DataResource, CloudAccount, ExternalDependency → Team | `owner_team_id` в таблицах этих типов | 0..1 |
| `operated_by` | Product, Service, Host, KubernetesCluster, DataResource, CloudAccount → Team | `operator_team_id` в таблицах этих типов | 0..1 |
| `depends_on` | Service → Service | `service_dependencies` | 0..n |
| `integrates_with` | Service → ExternalDependency | `service_integrations` | 0..n |
| `source_in` | Service → Repository | `service_repositories` | 0..n |
| `uses` | Deployment → DataResource | `deployment_data_resources` | 0..n |
| `runs_on` | Deployment → Host | `deployment_hosts` | 0..n |
| `runs_on` | Deployment → KubernetesCluster | `deployment_clusters` | 0..n |

`hosted_in` у ExternalDependency — только для сервиса этого аккаунта (Postbox), не для чужой системы вроде OPERA.

Таблицы связей: составной PK исключает дубли, обе колонки — внешние ключи.

| Таблица | Колонки | Ограничения |
|---|---|---|
| `service_dependencies` | `service_id`, `depends_on_service_id`, `required`, `purpose`, `protocol` | PK `(service_id, depends_on_service_id)`; `CHECK (service_id <> depends_on_service_id)`; циклы допустимы |
| `service_integrations` | `service_id`, `external_dependency_id`, `required`, `purpose`, `protocol` | PK по паре |
| `service_repositories` | `service_id`, `repository_id` | PK по паре; один Repository может быть у нескольких Service |
| `deployment_data_resources` | `deployment_id`, `data_resource_id`, `required`, `purpose` | PK по паре |
| `deployment_hosts` | `deployment_id`, `host_id` | PK по паре |
| `deployment_clusters` | `deployment_id`, `cluster_id` | PK по паре |

Атрибуты связей:

| Колонка | Тип | Правило |
|---|---|---|
| `required` | boolean | `true` — обязательная, `false` — optional, `NULL` — неизвестно; impact различает все три |
| `purpose` | text | Зачем нужна связь |
| `protocol` | text | `http`, `grpc`, `amqp`… — свободная строка |

## 6. ExternalBinding

Таблица `external_bindings` — ссылка объекта на объект внешней системы, часть агрегата объекта.

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK |
| `object_type`, `object_id` | enum, uuid | да | Владелец; существование проверяет доменный сервис (внешнего ключа на «любую» таблицу нет) |
| `system` | enum | да | `gitlab`, `argocd`, `kubernetes`, `yandex-cloud`, `selectel`, `timeweb`, `other` |
| `kind` | text | нет | Вид внешнего объекта: `Application`, `project`, `Deployment`, `StatefulSet`, `account` |
| `scope` | text | нет | Где ID уникален: кластер и namespace, инстанс Argo CD |
| `external_id` | text | да | UID, ID или имя во внешней системе |
| `url` | text | нет | Ссылка на карточке |

`UNIQUE NULLS NOT DISTINCT (system, kind, scope, external_id)`: внешний объект привязан не больше чем к одному объекту Atlas — на этом в P1 строится сопоставление Discovery. Индекс по `(object_type, object_id)`.

Примеры: Argo CD — `argocd / Application / argocd-main / shop-api-prod`; Kubernetes — `kubernetes / Deployment / k8s-prod/shop / <uid>`; облачный аккаунт — `yandex-cloud / account / — / <id>`.

## 7. Схема объекта

Состав узлов не хранится — его вычисляет рецепт типа (ТЗ, раздел 6). Хранится только оформление. Таблицы называются `diagrams*`, чтобы не путать со SQL-представлениями.

`diagrams` — одна на объект, создаётся при первом сохранении; до этого — авторазмещение ELK.

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK, он же `diagram_id` в аудите |
| `object_type`, `object_id` | enum, uuid | да | Центр схемы; `UNIQUE (object_id)` — одна схема на объект |
| `viewport` | jsonb | да | `{ x, y, zoom }` |
| `settings` | jsonb | да | Тема, режим прокладки линий, сетка, видимость подписей |
| `revision`, `created_at`, `updated_at` | | да | Сохранение схемы — одна ревизия |

`diagram_nodes` — PK `(diagram_id, node_key)`:

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `diagram_id` | uuid | да | FK `diagrams` |
| `node_key` | text | да | `object:<uuid>`, `group:<uuid>`, `note:<uuid>` |
| `kind` | enum | да | `object` — объект каталога; `group` — группа или контейнер; `note` — декоративная пометка |
| `object_type`, `object_id` | enum, uuid | для `object` | У `group`/`note` — `NULL` |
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
| `edge_key` | text | да | `<relation_type>:<source_id>:<target_id>`, `derived:<source_deployment_id>:<target_deployment_id>`, `note:<uuid>` |
| `kind` | enum | да | `relation` — связь каталога; `derived` — выведенный `depends_on`; `annotation` — декоративная стрелка |
| `source_key`, `target_key` | text | для `annotation` | `node_key` концов; у `relation`/`derived` концы берутся из графа |
| `label` | text | нет | Подпись на полотне, не меняет связь |
| `routing` | enum | да | `auto`, `manual` |
| `waypoints` | jsonb | да | `[{ x, y }]`, по умолчанию `[]` |
| `style` | jsonb | да | Тип линии, стрелки, цвет |

Сохранённые узлы и рёбра, которых больше нет в рецепте, не отображаются; новые узлы рецепта размещаются автоматически, не сдвигая сохранённые. Undo/redo живёт в клиенте и не хранится.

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
| `action` | enum | да | `create`, `update`, `archive`, `restore` (из архива), `revert` (возврат к прошлой ревизии) |
| `origin` | enum | да | `web`, `api`, `mcp`, `import`; `discovery` зарезервирован для P1 |
| `actor_kind` | enum | да | `anonymous` — посетитель Web/API, `agent` — MCP-клиент, `system` — seed и импорт |
| `actor_label` | text | нет | Неподтверждённая подпись; имя агента; `seed` |
| `comment` | text | нет | Необязательный комментарий при сохранении |
| `revision` | int | да | Ревизия объекта или схемы после изменения |
| `reverted_to_revision` | int | для `revert` | Какую версию вернули; revert проверяет актуальную ревизию и что цели связей существуют и не в архиве |
| `changed_fields` | text[] | да | Колонки и виды связей, например `runtime`, `depends_on` |
| `before`, `after` | jsonb | нет | Полный снимок агрегата: поля, связи, binding; для схемы — с узлами и рёбрами. `before` пуст у `create` |

`CHECK`: заполнены либо `object_type` и `object_id`, либо `diagram_id`. Индексы по `seq`, `(object_type, object_id)`, `diagram_id`, `transaction_id`, GIN по `related_object_ids`.

## 9. SQL-представления

Только чтение, создаются миграцией. Новая таблица объекта или связи — правка обоих представлений в той же миграции.

| Представление | Колонки | Для чего |
|---|---|---|
| `catalog_objects` | `object_type`, общие колонки раздела 3, `search_text` (hostname, IP, URL репозитория, `stack`) | Поиск `Cmd/Ctrl+K`, обзор качества, проверка ссылок «на любой объект», журнал |
| `graph_edges` | `relation_type`, `source_type`, `source_id`, `target_type`, `target_id`, `required`, `purpose`, `protocol` | Связи в обе стороны на карточке, рецепты схем, impact, выведенный `depends_on` |

Оба — `UNION ALL` по таблицам объектов и связей; колонки-ссылки попадают в `graph_edges` строками, где ссылка не `NULL`.

## 10. Вычисляется, не хранится

| Что | Правило |
|---|---|
| `depends_on` между Deployment | Deployment D (Service A, окружение E) зависит от Deployment B того же E для каждого `A depends_on B`. Нет B в E — от всех Deployment B с пометкой «неоднозначно». Нет Deployment B вовсе — зависимость остаётся на уровне Service. `required` берётся у связи Service |
| Ответственные Deployment | `owner_team_id`/`operator_team_id` его Service |
| Ответственные Host, KubernetesCluster, DataResource | Если нет ни своего владельца, ни эксплуатанта — оба берутся у CloudAccount. Карточка показывает источник наследования |
| Эффективный эксплуатант | `operator_team_id`, иначе эффективный владелец |
| `uses` на карточке Service | Объединение `uses` его Deployment, сгруппированное по `environment` |
| Impact | Обратный обход `graph_edges` по `runs_on`, `uses`, выведенному `depends_on` (в пределах окружения), `instance_of`, `part_of`; с путями, optional/неизвестными связями и ответственными |
| Состав схемы | Рецепт типа центрального объекта |
| Обзор качества | Без своей и унаследованной команды; без `description`; `delivery_methods` пусто или `unknown`; старый `updated_at`; Host/KubernetesCluster/DataResource без `cloud_account_id` |

Экспорт JSON: `{ format_version, exported_at, objects: { products, services, … }, relations: { service_dependencies, … }, external_bindings, diagrams }`; ссылки с одной целью — колонками внутри объектов, у `diagrams` вложены `nodes` и `edges`. Аудит не экспортируется. Импорт сохраняет UUID и идёт через доменный сервис с `origin = import`: сначала объекты без ссылок, затем ссылки и таблицы связей; объект с тем же slug и другим UUID — конфликт.

P1 добавит миграциями `sources`, `observations`, `discovery_runs`, `discovery_issues`; в P0 их и заготовок под них нет.

## 11. Решения вне ТЗ и неоднозначности

| # | Место в ТЗ | Вопрос | Принято здесь |
|---|---|---|---|
| 1 | 3.2 | «Необязательный `Service` допускается для технических объектов без продукта» — по смыслу необязателен Product | `services.product_id` может быть `NULL` |
| 2 | 3.3 | Кардинальность `part_of` не задана | 0..1 — однозначный drill-down и хлебные крошки |
| 3 | 3.2 | Словарь окружений не задан | Перечисление `prod`, `staging`, `dev`, `test`: выведенный `depends_on` сравнивает окружения на равенство |
| 4 | 3.2, 9.2 | Примеры `shop-api/prod` | Это `name`; slug — `shop-api-prod`, без `/` |
| 5 | 3.2 | Что значит «без своей команды» при наследовании | Нет ни владельца, ни эксплуатанта; иначе наследования нет |
| 6 | 3.1 | Значения `lifecycle` и `criticality` не заданы | Раздел 3 |
| 7 | 3.2 | Списки `runtime`, `kind`, `provider` даны с «и др.» | Значения из ТЗ и минимальные дополнения раздела 4; новые — правкой константы в коде |
| 8 | 3.1 | Где хранить ссылку на «любой объект» без общей таблицы | Пара `(object_type, object_id)` без внешнего ключа; существование проверяет доменный сервис, физического удаления нет |
| 9 | 3.1, 5 | Чем владеет связь при истории без собственного ID | Исходным объектом: связь редактируется его формой и пишется в его событие; цель видит событие через `related_object_ids` |
