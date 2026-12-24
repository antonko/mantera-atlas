export const archiveOptions = [
  { value: 'active', label: 'Без архивных' },
  { value: 'archived', label: 'Только архивные' },
  { value: 'all', label: 'Все записи' },
];

export const hostingKindLabels = {
  'cloud-rental': 'Аренда облака',
  owned: 'Собственная площадка',
} as const;

export const lifecycleLabels = {
  planned: 'Планируется',
  active: 'В работе',
  deprecated: 'Устаревает',
};
export const criticalityLabels = {
  low: 'Низкая',
  medium: 'Средняя',
  high: 'Высокая',
  critical: 'Критическая',
};
export const actionLabels = {
  create: 'Создание',
  update: 'Изменение',
  archive: 'Архивирование',
  restore: 'Возврат из архива',
  revert: 'Откат версии',
};
export const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

export const repositoryKindLabels = {
  application: 'Приложение',
  infrastructure: 'Инфраструктура',
  gitops: 'GitOps',
};

import type {
  clusterManagementKinds,
  dataResourceKinds,
  ObjectType,
} from '@/server/domain/catalog-schema';

export const showsExternalKeys = (type: ObjectType) =>
  type !== 'Team' && type !== 'Organization' && type !== 'Environment';

export const dataResourceKindLabels = {
  postgres: 'PostgreSQL',
  mysql: 'MySQL',
  clickhouse: 'ClickHouse',
  mongodb: 'MongoDB',
  redis: 'Redis',
  kafka: 'Kafka',
  rabbitmq: 'RabbitMQ',
  s3: 'S3',
  opensearch: 'OpenSearch',
  other: 'Другое',
} satisfies Record<(typeof dataResourceKinds)[number], string>;

export const clusterManagementLabels = {
  managed: 'Управляемый',
  'self-managed': 'Самостоятельное управление',
} satisfies Record<(typeof clusterManagementKinds)[number], string>;
export const serviceLinkFields = [
  ['monitoring_url', 'Мониторинг', 'Открыть мониторинг'],
  ['metrics_url', 'Метрики', 'Открыть метрики'],
  ['logs_url', 'Логи', 'Открыть логи'],
  ['error_tracking_url', 'Отслеживание ошибок', 'Открыть отслеживание ошибок'],
] as const;

export const serviceWebExposureLabels = {
  public: 'Публичный',
  internal: 'Внутренний',
  no_http: 'Без HTTP(S)',
};

export const serviceKindLabels = {
  api: 'API',
  frontend: 'Frontend',
  worker: 'Worker',
  job: 'Job',
  other: 'Другой',
};

export const runtimeLabels = {
  docker: 'Docker',
  swarm: 'Swarm',
  'vm-native': 'Нативный процесс',
  other: 'Другой',
  kubernetes: 'Kubernetes',
};
