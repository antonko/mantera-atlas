# Модель данных

Канонический источник: [метамодель](../../docs/metamodel.md), разделы 1–5, 8–10.

Team: общие колонки, contact nullable до 500. lifecycle всегда active, criticality null; не принимаются как редактируемые поля. Host: общие колонки, kind vm/bare-metal nullable, hostname nullable до 500, ip_addresses inet[] до 100 уникальных адресов без CIDR, stack до 50 элементов {name: slug до 100, version: непустая строка до 50}, уникальность name; cloud_scope nullable до 2000. Связи Host: cloud_account_id, owner_team_id, operator_team_id nullable UUID. У CloudAccount добавляются owner_team_id и operator_team_id nullable UUID. FK RESTRICT; новых связей на архивную цель нет, существующие сохраняются; правило действует на revert.

Общие лимиты переиспользуются: имя 1–200, slug 1–100, описание до 20000, теги до 20 без дублей, ссылки и binding до 50, комментарий до 2000. UUID неизменяем. Slug стабилен при переименовании. Архив обратим. Audit snapshots старых CloudAccount нормализуются отсутствующими null-связями. catalog_objects включает все три типа; graph_edges включает hosted_in, owned_by, operated_by. related_object_ids содержит добавленные и удалённые цели; история цели включает изменение связей, но не предлагает откат чужого агрегата.

Ответственные Host: если обе собственные команды null, наследуются обе у аккаунта. Эффективный эксплуатант — operator, иначе owner. Никаких редактируемых копий наследования.
