# Данные справочника организаций

- `organizations` — общие поля объекта и внешние ключи. Название обязательно после удаления краевых пробелов, максимум 200 символов. Описание необязательно, до 20 000 символов, ссылки и ключи — до 50 элементов каждого вида по общим правилам. Slug до 100 символов и уникален, включая архив. Lifecycle и criticality отсутствуют на входе, в снимках фиксированы как `active` и `null`.
- `teams.organization_id`, `cloud_accounts.organization_id`, `external_dependencies.organization_id` — nullable UUID, одну цель проверяет FK с `ON DELETE RESTRICT`. Новая ссылка на архивную цель отклоняется общим доменом.
- В `graph_edges` команда даёт `belongs_to_organization`, аккаунт и зависимость дают `legally_owned_by`. Изменившиеся идентификаторы целей входят в аудит источника.
- Миграция удаляет `billing_entity` из таблицы и снимков CloudAccount. У существующих источников связь изначально пуста.
- Будущий Product имеет необязательную ссылку `customer_organization_id` и ребро `commissioned_by`.
