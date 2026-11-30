# Changelog

## [0.2.0](https://github.com/antonko/mantera-atlas/compare/v0.1.0...v0.2.0) (2026-11-30)


### ⚠ BREAKING CHANGES

* **db:** запуск с новой историей миграций требует пустой базы. Аудит использует подтверждённых сотрудников и системный импорт.
* **catalog:** раздел переехал на /external-systems, тип и инструменты MCP используют ExternalSystem и external_system. Для запуска требуется чистая БД.
* маршрут площадок переехал на /hostings. MCP использует тип Hosting, инструменты hosting и поле размещения hosting_id. Миграция PostgreSQL сохраняет UUID и историю.
* **mcp:** инструмент find_object_by_external_key заменён на find_objects_by_external_keys с параметром keys.
* **catalog:** Начальная миграция рассчитана на новую базу. Дорелизные адреса форм, форматы снимков и источник аудита api удалены.
* **catalog:** поле billing_entity удалено из CloudAccount и снимков аудита. Юридический владелец задаётся через organization_id.
* **catalog:** DataResource принимает не больше одного из cloud_account_id, host_id и kubernetes_cluster_id. У ExternalDependency удалено поле cloud_account_id.
* **catalog:** MCP принимает external_keys вместо external_bindings. Миграция переносит прежние идентификаторы и URL, а старые снимки аудита читаются в новом формате.
* **catalog:** удалены operator_team_id и operated_by из модели, фильтров, MCP и БД; миграция удаляет роль из старых снимков аудита. Площадка теперь задаётся свободной строкой.
* **catalog:** Модели и MCP больше не принимают tags/tag. Прежняя цепочка миграций заменена одной начальной схемой без автоматического обновления старых БД. Локальная atlas_dev приведена к новой схеме с сохранением объектов и разрешённой очисткой старого аудита.
* **infrastructure:** удалены /api/v1 и OpenAPI каталога. Новые события не получают origin=api; уже записанные остаются читаемыми. GET /api/health сохранён.
* **cloud-accounts:** GET /cloud-accounts принимает только page и page_size; параметры q, provider и archived возвращают 400.
* тип Deployment, таблицы deployments и deployment_*, поле environment и delivery_methods удалены из модели; связи runs_on/uses хранятся в service_hosts, service_clusters, service_data_resources.

### Features

* **architecture:** добавить обзорную диаграмму размещения и связей ([4a4e3b5](https://github.com/antonko/mantera-atlas/commit/4a4e3b56ae2a1966c678beb5829f1dc567acf80f))
* **architecture:** показать вложенные размещения и связи с ресурсами ([7cbd290](https://github.com/antonko/mantera-atlas/commit/7cbd290ff2d0a5f944c9f1feb6923d4d8baf4fc9))
* **architecture:** показать зависимости между сервисами ([8cbac03](https://github.com/antonko/mantera-atlas/commit/8cbac037048db0a72999b706f12576a5b33a4a08))
* **architecture:** сохранять ручную раскладку отдельных блоков ([a5c9247](https://github.com/antonko/mantera-atlas/commit/a5c92470bd9d270c960a987c0191259191b7b4f5))
* **architecture:** унифицировать схемы и расширять рамки при перемещении ([b39fb2f](https://github.com/antonko/mantera-atlas/commit/b39fb2f22ef4d778eef23a37f4f9d508d84025a0))
* **architecture:** учитывать связи при авторазмещении ([29a4fff](https://github.com/antonko/mantera-atlas/commit/29a4fff6864e3c488061ce727e5c7b021e04abd0))
* **auth:** добавить корпоративный вход и права доступа ([0e74069](https://github.com/antonko/mantera-atlas/commit/0e740694630d9af46ba5fca6abac1dcfa19adf85))
* **catalog:** добавить боковые редакторы Kubernetes-кластера ([6f06531](https://github.com/antonko/mantera-atlas/commit/6f0653157d8b8c69b761039e295e0a3d57c3f24b))
* **catalog:** добавить веб-доступ и мониторинг сервисов ([0e63735](https://github.com/antonko/mantera-atlas/commit/0e6373563793c68af02f5ae288cf00b651980345))
* **catalog:** добавить вкладку влияния отказа сервиса ([3b29299](https://github.com/antonko/mantera-atlas/commit/3b29299b565e36a0ddacd33f8908478e78d5f743))
* **catalog:** добавить каталог продуктов и сервисов ([8c54476](https://github.com/antonko/mantera-atlas/commit/8c5447627276c2b904ba139a3264fc2664b29859))
* **catalog:** добавить каталог репозиториев ([7aa6633](https://github.com/antonko/mantera-atlas/commit/7aa6633cd15f8da054150e4f86e73d80ecfe5b1c))
* **catalog:** добавить команды и серверы ([4f7c74d](https://github.com/antonko/mantera-atlas/commit/4f7c74d21ff499c053542c71e6f4fce3c024c1ba))
* **catalog:** добавить отметку о требуемом внимании ([72597a5](https://github.com/antonko/mantera-atlas/commit/72597a5296b6c84961e148d4175dda76e65eb214))
* **catalog:** добавить ресурсы данных и внешние зависимости ([415e9a8](https://github.com/antonko/mantera-atlas/commit/415e9a8087587166120334deb48a62d8cd08184b))
* **catalog:** добавить справочник организаций ([6badeb7](https://github.com/antonko/mantera-atlas/commit/6badeb7657529ac4586e41819d9fed6157056da9))
* **catalog:** добавить ссылки на метрики, логи и ошибки ([0091126](https://github.com/antonko/mantera-atlas/commit/0091126806a3efb151ae6b99b3605e03f42b1615))
* **catalog:** заменить внешние привязки универсальными ключами ([78efb73](https://github.com/antonko/mantera-atlas/commit/78efb73b8f20ed38c9e03c344e01764b6326437b))
* **catalog:** открыть редакторы объектов в правых панелях ([20c8c46](https://github.com/antonko/mantera-atlas/commit/20c8c46a792458db1d16cc322f972025c47c957c))
* **catalog:** перенести создание объектов в правую панель ([6f8eae5](https://github.com/antonko/mantera-atlas/commit/6f8eae5807129577542d0e9d4d4d40bf2347166b))
* **catalog:** сгруппировать связи и упорядочить ссылки в карточках ([03a52d0](https://github.com/antonko/mantera-atlas/commit/03a52d061355be5ad9458a9b22f9996ceed86e6a))
* **catalog:** упростить размещение ресурсов данных ([df003fd](https://github.com/antonko/mantera-atlas/commit/df003fdf5bb6e98913096600a9ae1d1202b84cb2))
* **catalog:** упростить редактор и модель ответственности ([eaba3c0](https://github.com/antonko/mantera-atlas/commit/eaba3c0679796fde69a6d9322b9f917d198a8490))
* **chat:** добавить встроенный чат каталога ([5739915](https://github.com/antonko/mantera-atlas/commit/5739915a94ccbe33c69df02f8d1022819b81b323))
* **chat:** добавить трассировку чтения в dev-режиме ([d381feb](https://github.com/antonko/mantera-atlas/commit/d381feb5eee9562c12c1a034ed257dc042fd7a96))
* **chat:** добавлена очистка диалога ([a651cc8](https://github.com/antonko/mantera-atlas/commit/a651cc823d5c10d39729956482cac3c74ddcf88e))
* **chat:** объединить выбор инструментов и подготовку изменений ([5c6ecfb](https://github.com/antonko/mantera-atlas/commit/5c6ecfb356ac29c46a9e0229c808f9e9f11b0a8f))
* **chat:** показывать поток ответа и уплотнить панель ([9b7c40b](https://github.com/antonko/mantera-atlas/commit/9b7c40ba22fab20858ab38ac88278e9fab19747f))
* **chat:** улучшить диалог и правку полей обычной фразой ([a41ba33](https://github.com/antonko/mantera-atlas/commit/a41ba33d63556960ee4402f96f6ed0ce648a6087))
* **cloud-accounts:** разделить просмотр и редактор инфраструктуры ([c45f5f8](https://github.com/antonko/mantera-atlas/commit/c45f5f8cda73b6ec9f14c73d2cfb3932c31db068))
* **cloud-accounts:** реализовать вертикальный срез облачных аккаунтов ([bcfb9fc](https://github.com/antonko/mantera-atlas/commit/bcfb9fc37deb245c1c237a875bc551e4e3269dd6))
* **diagrams:** выделить рамки сервиса и хранилища на схеме ([4396014](https://github.com/antonko/mantera-atlas/commit/43960144d9fcdcf94707f5d90b01aa269ef04995))
* **diagrams:** добавить привязку к сетке и подписи из связей ([fcc7fb2](https://github.com/antonko/mantera-atlas/commit/fcc7fb22b5739012dfa3e99f0d4c5d3af9dfcd75))
* **diagrams:** добавить схему сервиса с рамками площадок ([a1fbfa8](https://github.com/antonko/mantera-atlas/commit/a1fbfa8c76c759441afb2205b8f237c8de036b03))
* **diagrams:** добавить схемы продуктов с автосохранением раскладки ([fe3b50d](https://github.com/antonko/mantera-atlas/commit/fe3b50db6dcd36a0efdd59da751a0b82353a736b))
* **diagrams:** показать связи сервиса в рамках размещения ([45a340a](https://github.com/antonko/mantera-atlas/commit/45a340aa3f72fd1b94ed8cc93b2579f147e80fee))
* **diagrams:** показать хранилища и сервисы других продуктов на схеме продукта ([59ce9dc](https://github.com/antonko/mantera-atlas/commit/59ce9dcb12722e717629bf0a84dd25d2784c1237))
* **diagrams:** уплотнить раскладку и подписать адаптивные связи ([02d8f44](https://github.com/antonko/mantera-atlas/commit/02d8f44012f4e18b0dfbf925c1fcfa3f856d1959))
* **history:** обновить историю и откат версий ([08debb8](https://github.com/antonko/mantera-atlas/commit/08debb8a48c639ac577a0ad5da695d39bc0c6eaa))
* **history:** разделить изменения объекта и входящих связей ([4430a1c](https://github.com/antonko/mantera-atlas/commit/4430a1ce82da7e39684e8b7982551ce0da07cf78))
* **hosts:** уплотнить фильтры и показывать по 50 записей ([a11b4a6](https://github.com/antonko/mantera-atlas/commit/a11b4a6915765e99de404ae134d65d141728da4d))
* **infrastructure:** добавить реквизиты аккаунта и исправить теги ([d6d6cd5](https://github.com/antonko/mantera-atlas/commit/d6d6cd5fdb3f358d5628851192e51a7156482e29))
* **infrastructure:** заменить каталожный REST на MCP ([83a0e67](https://github.com/antonko/mantera-atlas/commit/83a0e670bf35e75df571dd6ef86b4ea5207fde1c))
* **mcp:** добавить выпуск персонального ключа и компактный блок входа ([9175a5f](https://github.com/antonko/mantera-atlas/commit/9175a5f5dd7a3f5559f0fc624ee9416d19041873))
* **mcp:** добавить план и применение желаемого состояния ([19a86dd](https://github.com/antonko/mantera-atlas/commit/19a86dd03877b12debb4fcc26e9ffec018d7cd61))
* **mcp:** искать по доменам ссылок и сразу по всем типам ([ec75479](https://github.com/antonko/mantera-atlas/commit/ec754792d3ea56b61ebfceca85a25880bf543db9))
* **mcp:** открыть доступ по персональным ключам ([dca2464](https://github.com/antonko/mantera-atlas/commit/dca24645875c7db54f86d4c3c9095fca8a0e5ad9))
* **release:** добавлен ручной выпуск Atlas через Release Please ([9c09da9](https://github.com/antonko/mantera-atlas/commit/9c09da9578280aeef83506593faec53868957002))
* **search:** добавить глобальный поиск по каталогу ([985b341](https://github.com/antonko/mantera-atlas/commit/985b34140b0b95ffaa756f87c79a2d1967dc2978))
* **teams:** обновить карточку команды и убрать внешние привязки ([82d0c45](https://github.com/antonko/mantera-atlas/commit/82d0c45d7815765a9754643a3270a8de0da0c642))
* **theme:** заменить шафран янтарным акцентом ([6e21cf5](https://github.com/antonko/mantera-atlas/commit/6e21cf5373dae71678d6587927702e5de8110cab))
* **theme:** утвердить сине-зелёный акцент Atlas ([6658dac](https://github.com/antonko/mantera-atlas/commit/6658dac9eba6feb59b9322edccd7bf1808a3a113))
* **ui:** добавить значок вкладки Atlas ([d73df3e](https://github.com/antonko/mantera-atlas/commit/d73df3e74823b12b0be49e555aab90738b020825))
* **ui:** добавить оболочку Atlas и демо формы и схемы ([4ee92e5](https://github.com/antonko/mantera-atlas/commit/4ee92e53e8701ed60fc74c47efa2ea9d6ffc9950))
* **ui:** настроить заголовки вкладок Atlas ([8233e75](https://github.com/antonko/mantera-atlas/commit/8233e751c025cf007741ebd3fa8055fa00545b6b))
* **ui:** применять фильтры автоматически и сохранять фокус поиска ([fe165d2](https://github.com/antonko/mantera-atlas/commit/fe165d2f1269a9fc95b2538c86fb9e5073af7944))
* **ui:** улучшить списки, карточки и сравнение версий ([4feae99](https://github.com/antonko/mantera-atlas/commit/4feae99d987510cad7fb53ebce27488ff499b9e3))
* переименовать облачные аккаунты в площадки ([518dc68](https://github.com/antonko/mantera-atlas/commit/518dc684cf1f35e1fb72b6752d245b3c5100b730))


### Bug Fixes

* **architecture:** размещать площадки и серверы компактными рядами ([c4a84cb](https://github.com/antonko/mantera-atlas/commit/c4a84cb7192c9f34ddcbb6e515dcbad310fbe2d2))
* **auth:** обновление прав веб-сеанса без повторного входа ([78d700b](https://github.com/antonko/mantera-atlas/commit/78d700bf3ccca3e66e2f27ac0192bf1a99334d30))
* **catalog:** выровнять поля с ошибками в редакторе ([124c817](https://github.com/antonko/mantera-atlas/commit/124c8178b2e895fa2ff3bad356c685c594615427))
* **catalog:** оставить иконки редактирования кластера ([88a2a5d](https://github.com/antonko/mantera-atlas/commit/88a2a5dba9ce81b77e966f28406391d5890f40c2))
* **catalog:** различить статусы и скрыть пустые описания ([7fc14a7](https://github.com/antonko/mantera-atlas/commit/7fc14a704eae74ec3a7676b9a45e09ded4c7e6ec))
* **catalog:** разрешить внешние идентификаторы без префикса ([f15109b](https://github.com/antonko/mantera-atlas/commit/f15109b180b2b24884d2f16fc5a7cb93facac9b7))
* **catalog:** согласовать поиск и пакетное чтение списков ([54fa29e](https://github.com/antonko/mantera-atlas/commit/54fa29e25532b8956ea22c9453dcbdf028b7d12a))
* **catalog:** стабилизировать загрузку списков ([f8e4875](https://github.com/antonko/mantera-atlas/commit/f8e4875548eadf2d2e0da4b88925cae1d39a973b))
* **chat:** добавлен вывод Markdown в ответах ([fc6de29](https://github.com/antonko/mantera-atlas/commit/fc6de29c328b1c95fa0ee98dc6309cfff1449eb6))
* **chat:** добавлено подтверждение всех правок из чата ([1d4d116](https://github.com/antonko/mantera-atlas/commit/1d4d116accf03718892e8fa58d16ed64de7dc986))
* **chat:** карточки в ответах выбирает агент ([1e149c9](https://github.com/antonko/mantera-atlas/commit/1e149c973657b771433852314674f5e6b0a297fa))
* **chat:** подключить Terra через Responses API ([f0621b5](https://github.com/antonko/mantera-atlas/commit/f0621b578024abb4658eb6447f1eb2bb23d8210b))
* **chat:** удалён разбор фраз при подготовке правок ([1772e3e](https://github.com/antonko/mantera-atlas/commit/1772e3ed7f93a749422056f7f3d19146575fe409))
* **chat:** улучшено оформление ссылок в ответах ([2cdbb64](https://github.com/antonko/mantera-atlas/commit/2cdbb64d9464017c035e19c870b9e7f69b91b567))
* **ci:** закрыты HIGH в runner и скан Trivy не останавливает сборку ([7dea1b7](https://github.com/antonko/mantera-atlas/commit/7dea1b731c0f533de60e1991e4c388267778700d))
* **db:** показывать причину сбоя migrate и seed ([9701c97](https://github.com/antonko/mantera-atlas/commit/9701c97dddcff8e2f1780e46f8b8f1c990928550))
* **devops:** исправить права init-скрипта ([f7ab094](https://github.com/antonko/mantera-atlas/commit/f7ab094d2b05d3fd8fc44b3fb3cdbf37b2f72b46))
* **dev:** восстановить формы при входе через 127.0.0.1 ([d09400a](https://github.com/antonko/mantera-atlas/commit/d09400ad310263d6baa6d1f410d93c7464961ed0))
* **diagrams:** обновлять кеш после сохранения раскладки ([133c9c6](https://github.com/antonko/mantera-atlas/commit/133c9c6a2c61b74447db0288df83b2af4832f416))
* **diagrams:** убрать рассинхрон темы схемы при гидрации ([d1a77d2](https://github.com/antonko/mantera-atlas/commit/d1a77d2d597fe5f56383c5d44fba59ba8d495b47))
* **diagrams:** упростить маршруты связей на схеме продукта ([6061bec](https://github.com/antonko/mantera-atlas/commit/6061bec6e54731b42f03bf7691a848643c905847))
* **history:** исправить открытие и прокрутку панели ([fd5af7d](https://github.com/antonko/mantera-atlas/commit/fd5af7d795d37384fd2f2302a8171fb3fb920a58))
* **mcp:** оформить настройки как пункт общего меню ([bb0a21c](https://github.com/antonko/mantera-atlas/commit/bb0a21c9e8479815a747838f0086b81aa2ac7cb4))
* **navigation:** привести меню к структуре каталога ([6d72ddd](https://github.com/antonko/mantera-atlas/commit/6d72dddc3dc8c75523b0d6135f0a2ecb7ce2e7d3))
* **ui:** исправить курсор ссылок, обновить подписи и скрыть ключи команд ([5602255](https://github.com/antonko/mantera-atlas/commit/5602255b63c050615b1b0ba9d2cb905a9d19f99f))
* **ui:** скрыть внешние ключи организаций ([c1a9f2b](https://github.com/antonko/mantera-atlas/commit/c1a9f2bfad3c993cbf7e6e18a2309cb2f37ea712))
* **ui:** упорядочить карточки объектов, фильтры и навигацию ([70bdbba](https://github.com/antonko/mantera-atlas/commit/70bdbbad6d843730efdc7961539bbfd4e57f803b))
* выводить критические ошибки Atlas в консоль ([040c88a](https://github.com/antonko/mantera-atlas/commit/040c88a4aa4960bad9990a15c04bc43f4860540c))
* учесть направление связей в авторазмещении схемы сервиса ([c1719f7](https://github.com/antonko/mantera-atlas/commit/c1719f703e2a573eb22b9a9608f4fe11c85dfa27))


### Documentation

* упростить модель до каталога production-архитектуры ([fe0f4f6](https://github.com/antonko/mantera-atlas/commit/fe0f4f607305b37b877f6057d3225f19397fb6aa))


### Code Refactoring

* **catalog:** переименовать внешние системы ([afff09f](https://github.com/antonko/mantera-atlas/commit/afff09f1a343dd18b41e257a52869ca9a2686001))
* **catalog:** убрать дорелизную совместимость ([4d5edae](https://github.com/antonko/mantera-atlas/commit/4d5edae492fcc0417a0352830e46ade4ae447e7c))
* **catalog:** убрать теги и обновить начальную схему ([323fe76](https://github.com/antonko/mantera-atlas/commit/323fe7688393a5944350a6c828fbb7b4312d24e2))


### Build System

* **db:** пересобрана начальная схема Atlas ([8fa924b](https://github.com/antonko/mantera-atlas/commit/8fa924b0d720a728e8c42f8071e9b60fe9c7a611))
