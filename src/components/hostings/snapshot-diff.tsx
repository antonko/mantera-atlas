import { Stack, Text } from '@mantine/core';
import styles from './hostings.module.css';
import { hostingKindLabels } from './labels';

export const fieldLabels: Record<string, string> = {
  contact: 'Контакт',
  kind: 'Вид',
  web_exposure: 'Веб-доступ',
  monitoring_url: 'Ссылка на мониторинг',
  metrics_url: 'Ссылка на метрики',
  logs_url: 'Ссылка на логи',
  error_tracking_url: 'Ссылка на отслеживание ошибок',
  hostname: 'Hostname',
  url: 'URL репозитория',
  default_branch: 'Основная ветка',
  ip_addresses: 'IP-адреса',
  stack: 'Стек',
  management: 'Управление кластером',
  host_id: 'Сервер',
  kubernetes_cluster_id: 'Kubernetes-кластер',
  hosting_scope: 'Папка / проект / сеть',
  hosting_id: 'Площадка',
  owner_team_id: 'Команда-владелец',
  name: 'Название',
  slug: 'Slug',
  description: 'Описание',
  needs_attention: 'Требует внимания',
  attention_note: 'Пояснение к отметке',
  hosting_kind: 'Тип площадки',
  provider: 'Провайдер или инфраструктура',
  hosting_identifier: 'Идентификатор площадки',
  organization_id: 'Организация',
  customer_organization_id: 'Организация-заказчик',
  product_id: 'Продукт',
  repositories: 'Репозитории',
  hosts: 'Серверы запуска',
  clusters: 'Kubernetes-кластеры запуска',
  data_resources: 'Ресурсы данных',
  integrations: 'Внешние системы',
  dependencies: 'Зависимости от сервисов',
  lifecycle: 'Состояние',
  criticality: 'Критичность',
  links: 'Ссылки',
  external_keys: 'Внешние ключи',
  archived_at: 'Архив',
  id: 'UUID',
};
function show(field: string, value: unknown) {
  if (
    field === 'hosting_kind' &&
    (value === 'cloud-rental' || value === 'owned')
  )
    return hostingKindLabels[value];
  return value == null
    ? '—'
    : typeof value === 'boolean'
      ? value
        ? 'Да'
        : 'Нет'
      : typeof value === 'string'
        ? value
        : JSON.stringify(value, null, 2);
}
export function SnapshotDiff({
  before,
  after,
  fields,
}: {
  before: object | null;
  after: object;
  fields: string[];
}) {
  return (
    <Stack gap="md">
      {fields.length === 0 && (
        <Text size="sm" c="dimmed">
          Нет изменений для отображения.
        </Text>
      )}
      {fields.map((field) => (
        <div key={field}>
          <Text fw={500} size="sm">
            {fieldLabels[field] ?? field}
          </Text>
          <div className={styles.diff}>
            <div className={styles.diffBefore}>
              <Text size="xs" fw={600}>
                − До
              </Text>
              <pre className={styles.pre}>
                {show(
                  field,
                  before ? (before as Record<string, unknown>)[field] : null,
                )}
              </pre>
            </div>
            <div className={styles.diffAfter}>
              <Text size="xs" fw={600}>
                + После
              </Text>
              <pre className={styles.pre}>
                {show(field, (after as Record<string, unknown>)[field])}
              </pre>
            </div>
          </div>
        </div>
      ))}
    </Stack>
  );
}
