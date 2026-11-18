# Модель данных

`repositories` использует общие колонки объектов и добавляет обязательный
канонический уникальный `url`, необязательные `kind`
(`application`, `infrastructure`, `gitops`) и `default_branch`.
Общие `external_keys` и `audit_events` адресуют Repository по типу и UUID.
Архивация и возврат меняют архивную отметку, откат создаёт новую ревизию.
Связь `source_in` описана в [метамодели](../../docs/metamodel.md) и появится
при реализации Service.
