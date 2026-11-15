# Метамодель Atlas P0

Проектная детализация полей, связей и хранения по [ТЗ](Atlas_Development_DevOps_Spec_v02.md)
v0.19, разделы 3–6 и 9. Требования остаются в ТЗ; здесь — их раскладка в поля и ограничения.
При реализации канон — Zod-схемы `src/server/domain` и Drizzle-схема `src/server/db`;
изменение модели правится в коде и в этом документе вместе. Решения, которых нет в ТЗ,
и найденные неоднозначности собраны в разделе 11.

## 1. Соглашения

| Что | Правило |
|---|---|
| Идентификатор | `id uuid`, генерируется при создании, неизменяем, сохраняется при переименовании, импорте и экспорте |
| Slug | `^[a-z0-9]+(-[a-z0-9]+)*$`, до 100 символов; уникален в пределах типа вместе со старыми slug (алиасами) и архивными объектами; без `/` — участвует в URL |
| Имена полей | `snake_case` в колонках и в ключах JSONB |
| Время | `timestamptz`, UTC |
| Перечисления | Значения версионируются в Zod-схемах; расширение — правкой кода, не данных |
| JSONB | Строгая Zod-схема (`.strict()`), неизвестные ключи отклоняются — нет места для произвольных данных и секретов |
| URL | Только `http`/`https`, без `user:password@` |
| Удаление | Физического удаления в P0 нет: только `archived_at` и восстановление; каскадов нет |
| Ревизия | `revision int`, с 1, +1 на каждое изменение записи; запись требует `expected_revision`, иначе конфликт; ETag = ревизия |

## 2. Entity — общие поля

Таблица `entities`; одна таблица на все типы, специфичное — в `attributes`.

| Поле | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK |
| `type` | enum | да | Один из 10 типов раздела 3; неизменяем |
| `slug` | text | да | По умолчанию из `name`; `UNIQUE (type, slug)`; при переименовании старый slug уходит в алиасы |
| `name` | text | да | До 200 символов; отображаемое имя, например `shop-api/prod` |
| `description` | text | нет | Markdown; пустое попадает в обзор качества |
| `lifecycle` | enum | да | `planned`, `active` (по умолчанию), `deprecated`, `retired` |
| `criticality` | enum | нет | `low`, `medium`, `high`, `critical` |
| `tags` | text[] | да | По умолчанию `{}`; slug-формат, без дублей, до 20 |
| `links` | jsonb | да | `[{ title, url }]`, по умолчанию `[]`; документация, дашборды. Ссылки на объекты внешних систем — в `ExternalBinding` |
| `attributes` | jsonb | да | Схема по типу, раздел 3; по умолчанию `{}` |
| `revision` | int | да | Optimistic locking |
| `created_at`, `updated_at` | timestamptz | да | `updated_at` — для «давно не обновлявшихся» |
| `archived_at` | timestamptz | нет | `null` — активен; архивный объект нельзя выбрать целью новой связи |

Ответственные, продукт, хосты и прочие ссылки на объекты — только связи (раздел 4), не поля.

Таблица `entity_aliases` — старые slug:

| Поле | Тип | Правило |
|---|---|---|
| `entity_type`, `slug` | enum, text | PK; создание или переименование в занятый алиас — конфликт со ссылкой на владельца |
| `entity_id` | uuid | FK `entities`; поиск и старые URL по алиасу ведут на объект |

Возврат объекту его прежнего slug удаляет соответствующий алиас.

## 3. Атрибуты по типам

Все поля `attributes` необязательны, кроме отмеченных. Обязательные минимальны, чтобы черновая запись сохранялась.

| Тип | Поле | Тип | Обяз. | Значения и правило |
|---|---|---|---|---|
| `Product` | — | | | Только общие поля |
| `Service` | `kind` | enum | нет | `api`, `frontend`, `worker`, `job`, `other` |
| `Deployment` | `environment` | text | да | Slug-формат: `prod`, `staging`, `dev`…; по нему выводится `depends_on` между Deployment |
| | `runtime` | enum | нет | `kubernetes`, `docker`, `swarm`, `vm-native`, `other`; `null` — не указан |
| | `delivery_methods` | jsonb | да | `[{ method, status }]`, по умолчанию `[]`. `method`: `argocd`, `gitlab-ci`, `ssh-script`, `manual`, `none`, `unknown`; `status`: `active`, `legacy`. Метод в списке не повторяется; `none` и `unknown` только одни. Пусто или `unknown` — в обзор качества |
| `Repository` | `url` | text | да | Web-URL репозитория; участвует в поиске |
| | `kind` | enum | нет | `application`, `infrastructure`, `gitops` |
| | `default_branch` | text | нет | |
| `Host` | `kind` | enum | нет | `vm`, `bare-metal` |
| | `hostname` | text | нет | Поиск |
| | `ip_addresses` | text[] | нет | Валидные IPv4/IPv6, без дублей; поиск |
| | `os` | text | нет | |
| | `cloud_scope` | text | нет | Папка/проект/VPC/подсеть строкой, если нужно различить ресурсы внутри аккаунта |
| `KubernetesCluster` | `management` | enum | нет | `managed`, `self-managed` |
| | `version` | text | нет | |
| | `cloud_scope` | text | нет | Как у `Host` |
| `DataResource` | `kind` | enum | да | `postgres`, `redis`, `queue`, `s3`; вложенных объектов не порождает |
| | `version` | text | нет | |
| | `cloud_scope` | text | нет | Как у `Host` |
| `CloudAccount` | `provider` | enum | да | `yandex-cloud`, `selectel`, `timeweb`; внешний ID аккаунта — `ExternalBinding` |
| `Team` | `contact` | text | нет | Канал или адрес команды; состав и роли не моделируются |
| `ExternalDependency` | — | | | Только общие поля; внутреннее устройство не моделируется |

## 4. Связи: допустимые пары и кардинальность

Кардинальность считается по активным (неархивным) связям со стороны источника.

| Связь | Источник | Цель | У источника | Примечание |
|---|---|---|---|---|
| `part_of` | Service | Product | 0..1 | Service без продукта допустим |
| `instance_of` | Deployment | Service | ровно 1 | Создаётся в одной транзакции с Deployment |
| `runs_on` | Deployment | Host, KubernetesCluster | 0..n | |
| `uses` | Deployment | DataResource | 0..n | |
| `hosted_in` | Host, KubernetesCluster, DataResource, ExternalDependency | CloudAccount | 0..1 | Для ExternalDependency — только сервис этого аккаунта (Postbox), не чужая система |
| `depends_on` | Service | Service | 0..n | Себя нельзя; циклы допустимы |
| `integrates_with` | Service | ExternalDependency | 0..n | |
| `source_in` | Service | Repository | 0..n | Один Repository может быть у нескольких Service |
| `owned_by` | Product, Service, Host, KubernetesCluster, DataResource, CloudAccount, ExternalDependency | Team | 0..1 | |
| `operated_by` | Product, Service, Host, KubernetesCluster, DataResource, CloudAccount | Team | 0..1 | Без неё эксплуатирует владелец |

Любая пара вне таблицы отклоняется одинаково в формах, REST и MCP.

## 5. Relation

Таблица `relations`.

| Поле | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK |
| `type` | enum | да | Раздел 4 |
| `source_id`, `target_id` | uuid | да | FK `entities`; `source_id <> target_id`; тип, источник и цель неизменяемы — перенос = архивация + создание в одной транзакции |
| `attributes` | jsonb | да | Схема по типу связи, ниже; по умолчанию `{}` |
| `provenance` | enum | да | Origin создания: `web`, `api`, `mcp`, `import`; подробности — в аудите |
| `revision` | int | да | Optimistic locking |
| `created_at`, `updated_at` | timestamptz | да | |
| `archived_at` | timestamptz | нет | |

`UNIQUE (type, source_id, target_id)` включая архивные: повторное создание возвращает конфликт со ссылкой на существующую связь, архивную — восстанавливают. Обратная навигация — запросом по `target_id`, без хранения обратной связи.

Атрибуты связей:

| Связь | Поле | Тип | Правило |
|---|---|---|---|
| `depends_on`, `integrates_with`, `uses` | `required` | boolean | `true` — обязательная, `false` — optional, нет поля — неизвестно; impact различает все три |
| | `purpose` | text | Зачем нужна связь |
| `depends_on`, `integrates_with` | `protocol` | text | `http`, `grpc`, `amqp`… — свободная строка |
| остальные | — | | Атрибутов нет |

## 6. ExternalBinding

Таблица `external_bindings` — ссылка объекта на объект внешней системы.

| Поле | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK |
| `entity_id` | uuid | да | FK `entities` |
| `system` | enum | да | `gitlab`, `argocd`, `kubernetes`, `yandex-cloud`, `selectel`, `timeweb`, `other` |
| `kind` | text | нет | Вид внешнего объекта: `Application`, `project`, `Deployment`, `StatefulSet`, `account` |
| `scope` | text | нет | Где ID уникален: кластер и namespace, инстанс Argo CD |
| `external_id` | text | да | UID, ID или имя во внешней системе |
| `url` | text | нет | Ссылка, показывается на карточке |
| `revision`, `created_at`, `updated_at`, `archived_at` | | | Как у Relation |

`UNIQUE NULLS NOT DISTINCT (system, kind, scope, external_id)`: один внешний объект привязан не больше чем к одному объекту Atlas — на этом в P1 строится сопоставление Discovery.

Примеры: Argo CD — `argocd / Application / argocd-main / shop-api-prod`; объект Kubernetes — `kubernetes / Deployment / k8s-prod/shop / <uid>`; облачный аккаунт — `yandex-cloud / account / — / <id>`.

## 7. Схема объекта (View)

Состав узлов не хранится — его вычисляет рецепт типа (ТЗ, раздел 6). Хранится только оформление.

`views` — одна на объект, создаётся при первом сохранении; до этого — авторазмещение ELK.

| Поле | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK, он же `diagram_id` в аудите |
| `entity_id` | uuid | да | FK `entities`, `UNIQUE` — одна схема на объект |
| `viewport` | jsonb | да | `{ x, y, zoom }` |
| `settings` | jsonb | да | Тема, режим прокладки линий, сетка, видимость подписей |
| `revision`, `created_at`, `updated_at` | | да | Сохранение схемы — одна ревизия |

`view_nodes` — PK `(view_id, node_key)`:

| Поле | Тип | Обяз. | Правило |
|---|---|---|---|
| `view_id` | uuid | да | FK `views` |
| `node_key` | text | да | `entity:<uuid>`, `group:<uuid>`, `note:<uuid>` |
| `kind` | enum | да | `entity` — объект каталога; `group` — группа или контейнер; `note` — декоративная пометка |
| `entity_id` | uuid | для `entity` | FK `entities`; у `group`/`note` — `null` |
| `parent_key` | text | нет | Группа, в которую вложен узел |
| `x`, `y` | double | да | |
| `width`, `height` | double | нет | `null` — размер по умолчанию |
| `z_index` | int | да | По умолчанию 0 |
| `label` | text | нет | Только `group`/`note`; имя объекта берётся из каталога |
| `style` | jsonb | да | Цвет, рамка, свёрнутость группы |

`view_edges` — PK `(view_id, edge_key)`:

| Поле | Тип | Обяз. | Правило |
|---|---|---|---|
| `view_id` | uuid | да | FK `views` |
| `edge_key` | text | да | `rel:<relation_id>`, `derived:<source_deployment_id>:<target_deployment_id>`, `note:<uuid>` |
| `kind` | enum | да | `relation` — связь каталога; `derived` — выведенный `depends_on`; `annotation` — декоративная стрелка |
| `relation_id` | uuid | для `relation` | FK `relations` |
| `source_key`, `target_key` | text | для `annotation` | `node_key` концов; у `relation`/`derived` концы берутся из графа |
| `label` | text | нет | Подпись на полотне, не меняет связь |
| `routing` | enum | да | `auto`, `manual` |
| `waypoints` | jsonb | да | `[{ x, y }]`, по умолчанию `[]` |
| `style` | jsonb | да | Тип линии, стрелки, цвет |

Сохранённые узлы и рёбра, которых больше нет в рецепте, не отображаются; новые узлы рецепта размещаются автоматически, не сдвигая сохранённые. Undo/redo живёт в клиенте и не хранится.

## 8. Аудит

Таблица `audit_events`, append-only. Одна запись — изменение одного субъекта; все события одного вызова доменного сервиса пишутся в той же транзакции, что и изменение, и делят `transaction_id`. Отдельной таблицы транзакций нет.

| Поле | Тип | Обяз. | Правило |
|---|---|---|---|
| `event_id` | uuid | да | PK |
| `seq` | bigint identity | да | Стабильный порядок и курсор пагинации `/changes` |
| `occurred_at` | timestamptz | да | |
| `transaction_id` | uuid | да | Группировка массовых изменений |
| `subject_type` | enum | да | `entity`, `relation`, `external_binding`, `view` |
| `subject_id` | uuid | да | ID изменённой записи; для `view` это `diagram_id` |
| `entity_id` | uuid | нет | В чью историю попадает: сам объект; источник связи; владелец binding. Для `view` — `null`: сохранение схемы не создаёт событий на объекты |
| `related_entity_id` | uuid | нет | Цель связи — изменение связи видно в истории обоих концов |
| `entity_type` | enum | нет | Тип `entity_id`, для фильтра |
| `action` | enum | да | `create`, `update`, `archive`, `restore` (из архива), `revert` (возврат к прошлой ревизии) |
| `origin` | enum | да | `web`, `api`, `mcp`, `import`; `discovery` зарезервирован для P1 |
| `actor_kind` | enum | да | `anonymous` — посетитель Web/API, `agent` — MCP-клиент, `system` — seed и импорт |
| `actor_label` | text | нет | Неподтверждённая подпись; имя агента; `seed` |
| `comment` | text | нет | Необязательный комментарий при сохранении |
| `revision` | int | да | Ревизия субъекта после изменения |
| `reverted_to_revision` | int | для `revert` | Какую версию вернули |
| `changed_fields` | text[] | да | Для фильтра и краткого diff |
| `before`, `after` | jsonb | нет | Полные снимки записи; `before` пуст у `create`; для `view` — снимок с узлами и рёбрами |

## 9. Вычисляется, не хранится

| Что | Правило |
|---|---|
| `depends_on` между Deployment | Deployment D (Service A, окружение E) зависит от Deployment B того же E для каждого `A depends_on B`. Нет B в E — от всех Deployment B с пометкой «неоднозначно». Нет Deployment B вовсе — зависимость остаётся на уровне Service. `required` берётся у связи Service |
| Ответственные Deployment | `owned_by`/`operated_by` его Service |
| Ответственные Host, KubernetesCluster, DataResource | Если нет ни своей `owned_by`, ни `operated_by` — обе берутся у CloudAccount по `hosted_in`. Карточка показывает источник наследования |
| Эффективный эксплуатант | `operated_by`, иначе эффективный владелец |
| `uses` на карточке Service | Объединение `uses` его Deployment, сгруппированное по `environment` |
| Impact | Обратный обход `runs_on`, `uses`, выведенного `depends_on` (в пределах окружения), `instance_of`, `part_of`; с путями, optional/неизвестными связями и ответственными |
| Состав схемы | Рецепт типа центрального объекта |
| Обзор качества | Без своей и унаследованной команды; без `description`; `delivery_methods` пусто или `unknown`; старый `updated_at`; Host/KubernetesCluster/DataResource без `hosted_in` |

## 10. Хранение и экспорт

| Таблица | Ключи и ограничения |
|---|---|
| `entities` | PK `id`; `UNIQUE (type, slug)` |
| `entity_aliases` | PK `(entity_type, slug)`; FK `entity_id` |
| `relations` | PK `id`; FK концов; `UNIQUE (type, source_id, target_id)`; `CHECK (source_id <> target_id)`; partial `UNIQUE (type, source_id) WHERE archived_at IS NULL AND type IN ('part_of','instance_of','hosted_in','owned_by','operated_by')` |
| `external_bindings` | PK `id`; FK `entity_id`; `UNIQUE NULLS NOT DISTINCT (system, kind, scope, external_id)` |
| `views` | PK `id`; `UNIQUE (entity_id)` |
| `view_nodes` | PK `(view_id, node_key)` |
| `view_edges` | PK `(view_id, edge_key)` |
| `audit_events` | PK `event_id`; индексы по `seq`, `entity_id`, `related_entity_id`, `subject_id`, `transaction_id` |

Допустимые пары типов, «ровно один `instance_of`», уникальность slug относительно алиасов и запрет связи на архивный объект проверяет доменный сервис в транзакции записи.

Экспорт JSON: `{ format_version, exported_at, entities, entity_aliases, relations, external_bindings, views }`, где у `views` вложены `nodes` и `edges`. Аудит не экспортируется. Импорт сохраняет UUID, идёт через доменный сервис с `origin = import`; объект с тем же slug и другим UUID — конфликт.

P1 добавит миграциями `sources`, `observations`, `discovery_runs`, `discovery_issues`; в P0 их и заготовок под них нет.

## 11. Решения вне ТЗ и неоднозначности

| # | Место в ТЗ | Вопрос | Принято здесь |
|---|---|---|---|
| 1 | 3.1 и 3.2 | 3.1 называет `environment` атрибутом Relation, а 3.2 требует хранить различающееся по окружениям на Deployment и выводить `depends_on` | **Конфликт.** Атрибут `environment` у связей не вводится; переопределение на уровне Deployment — P1 по ТЗ. Нужна правка 3.1 |
| 2 | 3.2 | «Необязательный `Service` допускается для технических объектов без продукта» — по смыслу необязателен Product | `part_of` 0..1: Service может быть без Product |
| 3 | 3.3 | Кардинальность `part_of` не задана | 0..1 — однозначный drill-down и хлебные крошки |
| 4 | 3.2 | Словарь окружений не задан | Нормализованная slug-строка: выведенный `depends_on` сравнивает окружения на равенство |
| 5 | 3.2, 9.2 | Примеры `shop-api/prod` | Это `name`; slug — `shop-api-prod`, без `/` |
| 6 | 3.2 | Что значит «без своей команды» при наследовании | Нет ни `owned_by`, ни `operated_by`; иначе наследования нет |
| 7 | 3.1 | Значения `lifecycle` и `criticality` не заданы | Раздел 2 |
| 8 | 3.2 | Списки `runtime`, `kind`, `provider` даны с «и др.» | Значения из ТЗ и минимальные дополнения раздела 3; новые — правкой Zod-схемы |
| 9 | 3.1 | Хранение алиасов slug не описано; в 9 нет такой группы | Отдельная таблица `entity_aliases` ради уникальности на уровне БД |
