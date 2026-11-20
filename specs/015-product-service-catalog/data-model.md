# Модель 015

Канон — [метамодель, разделы 2–5](../../docs/metamodel.md). Общие поля каталога,
внешние ключи, жизненный цикл и версии совпадают с остальными типами.

- `products`: nullable UUID `owner_team_id` и `customer_organization_id`.
- `services`: nullable UUID `product_id` и `owner_team_id`. `kind` —
  `api`, `frontend`, `worker`, `job`, `other` или null. `stack` — до 50
  компонентов с уникальным именем в формате slug и версией 1–50 символов.
- Связи хранятся в `service_repositories`, `service_hosts`, `service_clusters`,
  `service_data_resources`, `service_integrations`, `service_dependencies`.
  У каждой строки два обязательных UUID, FK RESTRICT и первичный ключ по паре.
  Самоссылка запрещена, циклы допустимы. По целям есть обратные индексы.
- `required` — true, false или null. `purpose` — необязательный текст до 2000 символов,
  `protocol` — необязательная строка до 200 символов. Runtime на сервере —
  `docker`, `swarm`, `vm-native`, `other` или null. Для кластера вычисляется
  `kubernetes`. Эти поля допустимы только в ролях из метамодели.
- Архивирование не снимает связи. Новая цель должна существовать, быть
  допустимого типа и не находиться в архиве. Откат сохраняет новую ревизию.
