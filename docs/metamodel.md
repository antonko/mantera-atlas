# Метамодель Atlas

Справочник по рабочей схеме PostgreSQL. Типы и ограничения ввода задают [схемы каталога](../src/server/domain/catalog-schema.ts) и [общие поля](../src/server/domain/hosting-schema.ts). Таблицы, ограничения и представления определены в [Drizzle](../src/server/db/schema.ts) и [миграциях](../src/server/db/migrations).

## 1. Соглашения

| Что | Правило |
|---|---|
| Идентификатор | `id uuid`, генерируется при создании, неизменяем, сохраняется при переименовании; уникален во всём каталоге, поэтому ссылку «на любой объект» задаёт пара `(object_type, object_id)` |
| `object_type` | Перечисление из одиннадцати типов: `Environment`, `Product`, `Service`, `Repository`, `Host`, `KubernetesCluster`, `DataResource`, `Hosting`, `Team`, `Organization`, `ExternalSystem` |
| Slug | `^[a-z0-9]+(-[a-z0-9]+)*$`, до 100 символов; `UNIQUE` в таблице типа, включая архивные; без `/` — участвует в URL. Генерируется из `name` один раз при создании; при смене `name` не пересчитывается, меняется только явно; старый slug не сохраняется. Конфликт со slug архивного объекта сообщает, что объект в архиве |
| Имена | Таблицы и колонки — `snake_case`, таблицы во множественном числе |
| Время | `timestamptz`, UTC |
| Перечисления | Тип `enum` в таблицах ниже — колонка `text`; список значений — константа в коде, из неё Zod-схема, TS-тип и Drizzle `text(..., { enum })`. Для hosting_kind также действует CHECK в БД |
| JSONB | Списки ссылок и компонентов стека, раскладки, снимки аудита и результаты операций чата |
| URL | Только `http`/`https`, без `user:password@` |
| Внешние ключи | `ON DELETE RESTRICT`; объекты физически не удаляются, только архивируются |
| Секреты | В полях каталога запрещено хранить секреты |

## 2. Агрегат объекта

Единица записи, ревизии и истории — **объект вместе с тем, чем он владеет**:

| Входит в агрегат | Хранение |
|---|---|
| Собственные поля | Строка таблицы типа |
| Исходящие связи с одной целью | Колонки-ссылки этой строки |
| Исходящие связи «многие ко многим» | Строки таблиц связей, где объект — источник |
| Внешние ключи | Строки `external_keys` этого объекта |

- Любое изменение агрегата — одна транзакция: проверка `expected_revision`, запись, `revision + 1`, `updated_at`, событие аудита.
- Связь редактируется в форме исходного объекта и в MCP — так же; на карточке цели она только для чтения.
- Удаление связи или внешнего ключа — удаление строки или `NULL` в колонке; прежнее состояние остаётся в `before` события, вернуть его можно revert.
- Связи допустимы только между действующими объектами. При архивировании ссылки в колонках обнуляются, строки таблиц связей удаляются с обеих сторон графа.
- Каждый затронутый источник получает одну ревизию и запись истории в общей транзакции. Восстановление объекта не возвращает связи. Откат пропускает удалённые архивированием связи и сохраняет их замену.

## 3. Общие колонки таблиц объектов

Есть в каждой из 11 таблиц. В Drizzle — один объект колонок, подставляемый в каждую таблицу; в БД общей таблицы нет.

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `id` | uuid | да | PK |
| `slug` | text | да | Раздел 1 |
| `name` | text | да | До 200 символов; отображаемое имя, например `SHOP API` |
| `description` | text | нет | Markdown |
| `needs_attention` | boolean | да | Отметка «Требует внимания». По умолчанию false |
| `attention_note` | text | нет | Пояснение до 2000 символов, очищается при снятии отметки |
| `lifecycle` | enum | да | `planned`, `active` (по умолчанию), `deprecated`; выведенный из работы объект архивируется |
| `criticality` | enum | нет | `low`, `medium`, `high`, `critical` |
| `links` | jsonb | да | `[{ title, url }]`, по умолчанию `[]`; документация, дашборды, staging-адреса, Swagger, pipeline. Связей и объектов не создаёт. Идентификаторы ресурсов — в `external_keys` |
| `revision` | int | да | С 1; проверяется через `expected_revision` |
| `created_at`, `updated_at` | timestamptz | да | `updated_at` — время последней правки |
| `archived_at` | timestamptz | нет | `null` — активен |

Форма не показывает `lifecycle` и `criticality` у Team, Environment и Organization и `criticality` у Repository: колонки общие, но для этих типов смысла не имеют.

## 4. Таблицы объектов: собственные колонки

Колонки, кроме отмеченных, необязательны, чтобы черновая запись сохранялась. Колонки-ссылки — в разделе 5.

| Таблица (тип) | Колонка | Тип | Обяз. | Значения и правило |
|---|---|---|---|---|
| `products` (`Product`) | — | | | Общие колонки и ссылки на команду-владельца и организацию-заказчика |
| `services` (`Service`) | `kind` | enum | нет | `api`, `frontend`, `worker`, `job`, `other` |
| `environments` (`Environment`) | — | | | Общие колонки, неизменяемый уникальный slug окружения и отображаемое название |
| `service_environments` | `web_exposure` | enum | нет | `public`, `internal`, `no_http`; NULL — не указано |
| | `monitoring_url` | text | нет | HTTP(S), до 2000 символов, без встроенного логина и пароля |
| | `metrics_url` | text | нет | HTTP(S), до 2000 символов, без встроенного логина и пароля |
| | `logs_url` | text | нет | HTTP(S), до 2000 символов, без встроенного логина и пароля |
| | `error_tracking_url` | text | нет | HTTP(S), до 2000 символов, без встроенного логина и пароля |
| | `stack` | jsonb | да | Стек конфигурации сервиса: `node 22`, `next 15`; формат ниже |
| `repositories` (`Repository`) | `url` | text | да | HTTP(S) URL без учётных данных, параметров и фрагмента; перед записью нормализуется: хост в нижнем регистре, без `.git` и завершающего `/`. `UNIQUE` — защита от дублей при повторном прогоне агента |
| | `kind` | enum | нет | `application`, `infrastructure`, `gitops` |
| | `default_branch` | text | нет | |
| `hosts` (`Host`) | `kind` | enum | нет | `vm`, `bare-metal` |
| | `hostname` | text | нет | Поиск; до 500 символов |
| | `ip_addresses` | inet[] | да | По умолчанию `{}`; до 100 IPv4/IPv6 без CIDR и дублей после канонизации; поиск |
| | `stack` | jsonb | да | ОС и системное ПО: `ubuntu 24.04`, `docker 27` |
| | `hosting_scope` | text | нет | Папка/проект/VPC/подсеть строкой, если нужно различить ресурсы внутри площадки |
| `kubernetes_clusters` (`KubernetesCluster`) | `management` | enum | нет | `managed`, `self-managed` |
| | `stack` | jsonb | да | Версия Kubernetes и ключевых компонентов: `kubernetes 1.31`, `cilium 1.16` |
| | `hosting_scope` | text | нет | Как у `hosts` |
| `data_resources` (`DataResource`) | `kind` | enum | да | Движок: `postgres`, `mysql`, `clickhouse`, `mongodb`, `redis`, `kafka`, `rabbitmq`, `s3`, `opensearch`, `other`; вложенных объектов не порождает |
| | `stack` | jsonb | да | Версия движка и расширения: `postgres 16.4`, `postgis 3.4` |
| | `hosting_scope` | text | нет | Как у `hosts` |
| `hostings` (`Hosting`) | `provider` | text | да | Непустая строка до 200 символов, пробелы по краям удаляются; название провайдера или собственной инфраструктуры |
| | `hosting_kind` | text | при создании | `cloud-rental` (аренда облака) или `owned` (собственная площадка); у ранее созданных записей без классификации допускается NULL |
| | `hosting_identifier` | text | нет | Внешний идентификатор площадки до 500 символов, без уникальности и автоматического создания внешнего ключа |
| `organizations` (`Organization`) | — | | | Только общие колонки и внешние ключи |
| `teams` (`Team`) | `contact` | text | нет | Канал или адрес команды, до 500 символов; состав и роли не моделируются |
| `external_systems` (`ExternalSystem`) | — | | | Только общие колонки и ссылки; внутреннее устройство не моделируется |

`stack` — то, на чём построен объект, списком `[{ name, version }]`, по умолчанию `[]`:

| Поле | Правило |
|---|---|
| `name` | Обязательно; slug-формат (`node`, `next`, `ubuntu`, `postgres`); не повторяется в списке. Словаря нет — любое имя |
| `version` | Обязательно; свободная строка до 50 символов: `22.11.0`, `24.04 LTS`, `16` |

До 50 компонентов в списке; непустая version. Для Host hosting_scope — до 2000 символов.

Порядок элементов сохраняется и показывается на карточке. Поиск находит объект по `name` и по паре `name version`.

`shortcut: инфраструктурный Repository (Terraform, Ansible) связи в графе не имеет и указывается в links Host, KubernetesCluster или Hosting, ввести связь при реальной потребности`.

### Окружения сервиса

Справочник `/environments` поставляется с production, staging, test и development. Редактор может добавлять записи, менять названия и архивировать свободные записи, кроме базовой production. Изменение кода запрещено. Архивный сервис сохраняет свои конфигурации.

Конфигурация входит в агрегат сервиса. В `service_environments` первичный ключ составляют `service_id` и `environment` (FK на `environments.slug`). Поле `environment_links` содержит список ссылок того же формата, что у объекта. UUID `node_id` позволяет отдельно показать соседа из другой среды. Принадлежность продукту, команда и репозитории общие. У конфигураций одна ревизия. Откат восстанавливает сервис целиком.

Формы и MCP изменяют одну конфигурацию за операцию. `environment` выбирает её по коду. При создании по умолчанию используется production, при чтении и обновлении существующего сервиса без явного выбора используется production или первая конфигурация по коду. Остальные конфигурации возвращаются в `other_environments` только для чтения. Для добавления указывают новый код из справочника. Для удаления через `update_service` указывают код и `remove_environment: true`. Нельзя удалить последнюю конфигурацию или цель входящей зависимости. Копирование в форме открывает проверку связей, уникальные ключи остаются у исходной конфигурации.

## 5. Связи

Допустимые пары и кардинальность задаёт сама схема: колонки нужной связи нет у недопустимого типа источника, а внешний ключ ведёт только в таблицу допустимой цели.

| Связь | Источник → цель | Хранение | У источника |
|---|---|---|---|
| `part_of` | Service → Product | `services.product_id` | 0..1 |
| `hosted_in` | Host, KubernetesCluster, DataResource → Hosting | `hosting_id` в `hosts`, `kubernetes_clusters`, `data_resources` | 0..1 |
| `owned_by` | Product, Service, Host, KubernetesCluster, DataResource, Hosting, ExternalSystem → Team | `owner_team_id` в таблицах этих типов | 0..1 |
| `belongs_to_organization` | Team → Organization | `teams.organization_id` | 0..1 |
| `legally_owned_by` | Hosting, ExternalSystem → Organization | `organization_id` в `hostings` и `external_systems` | 0..1 |
| `commissioned_by` | Product → Organization | `products.customer_organization_id` | 0..1 |
| `depends_on` | Service → Service | `service_dependencies` | 0..n |
| `integrates_with` | Service → ExternalSystem | `service_integrations` | 0..n |
| `source_in` | Service → Repository | `service_repositories` | 0..n |
| `runs_on` | Service → Host | `service_hosts` | 0..n |
| `runs_on` | Service → KubernetesCluster | `service_clusters` | 0..n |
| `uses` | Service → DataResource | `service_data_resources` | 0..n |
| `runs_on` | DataResource → Host | `data_resources.host_id` | 0..1 |
| `runs_on` | DataResource → KubernetesCluster | `data_resources.kubernetes_cluster_id` | 0..1 |

`DataResource` имеет максимум одно место размещения из `hosting_id`, `host_id`
и `kubernetes_cluster_id`. Ограничение проверяют доменный слой и PostgreSQL.
У `ExternalSystem` есть команда-владелец, организация-владелец и входящие интеграции Service. Связи с Organization не участвуют в impact.
У Service несколько размещений в одном окружении допустимы. Каждый реальный ресурс можно использовать в разных окружениях.

Таблицы связей: составной PK исключает дубли, обе колонки — внешние ключи `ON DELETE RESTRICT` (раздел 1). Строки принадлежат агрегату источника: добавляются и удаляются только его записью; архивация цели обновляет источник (раздел 2).

| Таблица | Колонки | Ограничения |
|---|---|---|
| `service_dependencies` | `service_id`, `environment`, `depends_on_service_id`, `target_environment`, `required`, `purpose`, `protocol` | PK `(service_id, environment, depends_on_service_id)`. Цель — существующая конфигурация. По умолчанию target_environment совпадает с environment; `CHECK (service_id <> depends_on_service_id)`; циклы допустимы |
| `service_integrations` | `service_id`, `environment`, `external_system_id`, `required`, `purpose`, `protocol` | PK по сервису, окружению и цели |
| `service_repositories` | `service_id`, `repository_id` | PK по паре; один Repository может быть у нескольких Service |
| `service_hosts` | `service_id`, `environment`, `host_id`, `runtime` | PK по сервису, окружению и цели; FK на `services` и `hosts` |
| `service_clusters` | `service_id`, `environment`, `kubernetes_cluster_id` | PK по сервису, окружению и цели; FK на `services` и `kubernetes_clusters`; runtime всегда `kubernetes`, колонки нет |
| `service_data_resources` | `service_id`, `environment`, `data_resource_id`, `required`, `purpose` | PK по сервису, окружению и цели; FK на `services` и `data_resources`; один DataResource может использоваться несколькими Service |

Атрибуты связей:

| Колонка | Тип | Правило |
|---|---|---|
| `required` | boolean | `true` — обязательная, `false` — optional, `NULL` — неизвестно; impact различает все три |
| `purpose` | text | Зачем нужна связь, до 2000 символов |
| `protocol` | text | `http`, `grpc`, `amqp`… — свободная строка до 200 символов |
| `runtime` | enum | Только `service_hosts`, необязательно: `docker`, `swarm`, `vm-native`, `other`; `NULL` — неизвестно. Kubernetes на Host не указывается: самостоятельно развёрнутый кластер — объект `KubernetesCluster` |

## 6. Внешние ключи

Таблица `external_keys` хранит до 50 ключей на объект любого типа, включая Team. Ключи входят в агрегат и аудит объекта. Внутренние связи каталога отражаются в `graph_edges`.

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `key` | text | да | Первичный ключ. Непустая строка до 2400 байт UTF-8, без переноса строк и нулевого символа |
| `environment` | text | нет | Код конфигурации сервиса, пустой для общего ключа |
| `object_type`, `object_id` | enum, uuid | да | Владелец. Индекс по паре, существование проверяет доменный сервис |
| `url` | text | нет | HTTP(S) без логина и пароля. Переход к внешнему ресурсу |

При глобально уникальном внешнем ID ключом может быть сам ID. Для локальных ID
источник обозначает конкретный кластер, инстанс или аккаунт, например
`my-cloud-prod:vm/84721`. Atlas хранит ключ целиком. MCP
`find_objects_by_external_keys` принимает до 100 ключей. Каждый ключ сравнивается целиком
с учётом регистра после удаления пробелов по краям, поиск включает архивные объекты только при явном выборе режима архива.

В формах и MCP запись представлена массивом `external_keys` с элементами
`{ key, url? }`. При обновлении пропущенный массив сохраняется, пустой очищает ключи.
Конфликт ключа возвращает сведения о владельце. Изменение ключей и аудит сохраняются
одной транзакцией. Ключи других окружений сохраняются при изменении выбранного.

Желаемое состояние MCP (`plan_changes`, `apply_changes`) использует те же поля, но ссылки
записываются по slug цели без суффикса `_id`: `owner_team`, `product`, `hosts[].host`.
Объект сопоставляется по типу и slug. Применение пишет все объекты одной транзакцией
с общим `transaction_id`, объекты без изменений не получают события.
[Контракт](../specs/017-mcp-desired-state/contracts/mcp.md).

## 7. Раскладки

Схемы Product и Service используют одну строку `diagrams` на пару UUID объекта и кода окружения. Поле `viewport` хранит положение камеры и масштаб. Таблица `diagram_nodes` хранит координаты `x`, `y`, ключ узла и UUID объекта. Ключ строки — пара `diagram_id`, `node_key`. Рёбра строятся из связей каталога при чтении.

У общей схемы `/architecture` отдельная строка на каждое окружение с `object_id IS NULL`. Позиции блоков находятся в `diagrams.settings.positions`. При сохранении обе реализации проверяют ревизию и состав узлов, обновляют раскладку и добавляют событие с `diagram_id` в одной транзакции. [Схема объекта](../src/server/domain/diagram-layout.ts) · [Общая схема](../src/server/domain/architecture-layout.ts)

## 8. Аудит

Таблица `audit_events`, append-only. Одно событие — изменение одного агрегата или одной схемы; все события одного вызова доменного сервиса пишутся в той же транзакции, что и изменение, и делят `transaction_id`. Отдельной таблицы транзакций нет.

| Колонка | Тип | Обяз. | Правило |
|---|---|---|---|
| `environment` | text | нет | Код изменённой конфигурации или схемы. Общие изменения и прежние события без кода входят в каждую выборку |
| `event_id` | uuid | да | PK |
| `seq` | bigint identity | да | Стабильный порядок и курсор пагинации `/changes` |
| `occurred_at` | timestamptz | да | |
| `transaction_id` | uuid | да | Группировка массовых изменений |
| `object_type`, `object_id` | enum, uuid | для объекта | Чей агрегат изменён |
| `diagram_id` | uuid | для схемы | Сохранение схемы не создаёт событий на объекты: `object_*` пусты |
| `related_object_ids` | uuid[] | да | Цели добавленных, изменённых и удалённых связей — событие видно и в их истории; по умолчанию `{}` |
| `action` | enum | да | `create`, `update`, `archive`, `restore` («вернуть из архива»), `revert` («откатить к версии N») |
| `origin` | enum | да | `web`, `mcp`, `import`; с этапа 032 также `chat`; `discovery` зарезервирован для P1 |
| `actor_kind` | enum | да | Вычисляется доменным сервисом из `origin` и из запроса не принимается: `web`, `mcp` и `chat` — `user` с обязательным UUID подтверждённого сотрудника; `import` — `system` без UUID сотрудника (seed и импорт) |
| `actor_user_id` | uuid FK | для `user` | Ссылка на `atlas_users.id`. Запись истории препятствует удалению автора. Для системных событий NULL |
| `actor_label` | text | нет | Снимок имени сотрудника или системная подпись |
| `comment` | text | нет | Необязательный комментарий при сохранении |
| `revision` | int | да | Ревизия объекта или схемы после изменения |
| `reverted_to_revision` | int | для `revert` | Какую версию вернули. Revert — обновление по общим правилам: проверяет актуальную ревизию, учитывает снятие связей при архивировании (раздел 2) |
| `changed_fields` | text[] | да | Имена изменённых полей, например `stack`, `runs_on`, `depends_on` |
| `before`, `after` | jsonb | нет | Полный снимок агрегата: поля, связи с атрибутами, внешние ключи; для схемы — позиции и viewport. `before` пуст у `create` |

`CHECK`: заполнены либо `object_type` и `object_id`, либо `diagram_id`. Индексы по `seq`, `(object_type, object_id)`, `diagram_id`, `transaction_id`, GIN по `related_object_ids`.

## 9. SQL-представления

Только чтение, создаются миграцией. Новая таблица объекта или связи — правка обоих представлений в той же миграции.

| Представление | Колонки | Для чего |
|---|---|---|
| `catalog_objects` | `object_type`, общие колонки раздела 3, `search_text` (hostname, IP, URL репозитория, `stack`, названия и URL `links`, внешние ключи и их URL) | Поиск `Cmd/Ctrl+K`, проверка ссылок «на любой объект», журнал |
| `graph_edges` | `relation_type`, `source_type`, `source_id`, `target_type`, `target_id`, `required`, `purpose`, `protocol`, `runtime`, `environment`, `target_environment` | Связи в обе стороны на карточке, рецепты схем, impact |

Глобальный поиск и MCP `search_catalog` ищут подстроку в `search_text` без учёта регистра. Полный UUID дополнительно сравнивается с `id`.

Оба — `UNION ALL` по таблицам объектов и связей; колонки-ссылки попадают в `graph_edges` строками, где ссылка не `NULL`. Атрибут, которого нет у таблицы, — `NULL`; `runtime` берётся из `service_hosts`, у строк `service_clusters` — константа `kubernetes`. Всё содержимое `graph_edges` — исходные связи; выведенных рёбер нет.

## 10. Вычисляется, не хранится

| Что | Правило |
|---|---|
| Ответственные Service | Если нет своего владельца — он берётся у Product |
| Ответственные Host, KubernetesCluster, DataResource | Если нет своего владельца — он берётся у Hosting |
| Наследование на карточке | Карточка показывает источник наследования |
| Влияние сервиса | Обратный обход зависимостей по парам сервис и окружение до потребителей, затем переход к продуктам. Для нескольких путей выбирается самый сильный, при равной силе — кратчайший. [Расчёт](../src/server/domain/service-impact.ts) |

## 11. Вход, MCP и чат

| Таблица | Что хранится |
| --- | --- |
| `atlas_users` | Сотрудник с уникальной парой issuer и subject |
| `oidc_attempts`, `atlas_sessions` | Состояние входа, серверные сеансы, сроки сеанса и проверки доступа |
| `atlas_mcp_keys` | Один отпечаток SHA-256 на владельца, UUID версии ключа и время выпуска |
| `atlas_mcp_grants` | Зашифрованный refresh token, уровень доступа, срок подтверждения и номер решения. Разрешение используется также для обновления прав веб-сеанса |
| `chat_receipts` | Квитанция подтверждения записи по паре сеанс и UUID запроса. Хранятся исход операции, ссылки на объекты или конфликт. Переписка живёт в памяти вкладки |
