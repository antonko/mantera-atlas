import type { Pool } from 'pg';
import { createEntity, getEntityBySlug } from '../domain/catalog';
import type { ObjectType } from '../domain/catalog-schema';
import { DomainError } from '../domain/errors';

export async function seed(pool: Pool) {
  const context = { origin: 'import' as const, actor_label: 'seed' };
  async function add<T extends { slug: string; name: string }>(
    type: ObjectType,
    input: T,
  ) {
    try {
      await getEntityBySlug(pool, type, input.slug);
      return;
    } catch (error) {
      if (!(error instanceof DomainError && error.body.code === 'NOT_FOUND'))
        throw error;
    }
    try {
      await createEntity(pool, type, input, context);
    } catch (error) {
      if (
        !(
          error instanceof DomainError &&
          ['SLUG_CONFLICT', 'REPOSITORY_URL_CONFLICT'].includes(error.body.code)
        )
      )
        throw error;
    }
  }
  await add('Organization', {
    name: 'Гранд Отель',
    slug: 'grand-hotel',
    description:
      'Юридическое лицо отеля. Владеет облачным аккаунтом и системой бронирования.',
  });
  const organization = await getEntityBySlug(
    pool,
    'Organization',
    'grand-hotel',
  );
  for (const input of [
    {
      name: 'Платформа',
      slug: 'platform',
      contact: 'platform@example.com',
    },
    {
      name: 'Команда SHOP',
      slug: 'shop-team',
      contact: 'shop@example.com',
      organization_id: organization.id,
    },
  ])
    await add('Team', input);
  const team = await getEntityBySlug(pool, 'Team', 'platform');
  const accounts = [
    {
      name: 'YC SHOP',
      slug: 'yc-shop',
      provider: 'yandex-cloud',
      description: 'Production-аккаунт продукта SHOP',
      organization_id: organization.id,
      external_keys: [
        {
          key: 'yc-shop:cloud/demo-cloud-shop',
          url: 'https://console.yandex.cloud/',
        },
      ],
    },
    {
      name: 'YC Platform',
      slug: 'yc-platform',
      provider: 'yandex-cloud',
      description: 'Общая production-платформа',
    },
    {
      name: 'Selectel Production',
      slug: 'selectel-prod',
      provider: 'selectel',
      description: 'Серверы основной площадки',
      links: [{ title: 'Консоль', url: 'https://my.selectel.ru/' }],
    },
    {
      name: 'Собственная серверная',
      slug: 'own-datacenter',
      provider: 'other',
    },
  ];
  for (const account of accounts)
    await add('CloudAccount', { ...account, owner_team_id: team.id });
  const account = await getEntityBySlug(pool, 'CloudAccount', 'yc-platform');
  const hostAccounts = await Promise.all(
    accounts.map(({ slug }) => getEntityBySlug(pool, 'CloudAccount', slug)),
  );
  for (const input of [
    {
      name: 'SHOP API 01',
      slug: 'shop-api-01',
      kind: 'vm',
      hostname: 'shop-api-01.prod.internal',
      ip_addresses: ['10.20.0.11', '2001:db8::11'],
      stack: [
        { name: 'ubuntu', version: '24.04 LTS' },
        { name: 'docker', version: '27' },
      ],
      cloud_account_id: account.id,
    },
    {
      name: 'Сервер аналитики и общих production-ресурсов',
      slug: 'analytics-01',
      kind: 'bare-metal',
      hostname: 'analytics-01.prod.internal',
      ip_addresses: ['10.20.0.12'],
      stack: [{ name: 'debian', version: '12' }],
      owner_team_id: team.id,
    },
    ...Array.from({ length: 178 }, (_, index) => {
      const number = String(index + 1).padStart(3, '0');
      const role = ['API SHOP', 'Веб SHOP', 'База данных', 'Мониторинг'][
        index % 4
      ];
      return {
        name: `Демо ${role} ${number}`,
        slug: `demo-host-${number}`,
        description:
          'Демонстрационный сервер для проверки фильтров и пагинации',
        kind: index % 5 === 0 ? 'bare-metal' : 'vm',
        hostname: `demo-host-${number}.prod.example.com`,
        ip_addresses: [`10.30.0.${index + 1}`],
        lifecycle: ['active', 'planned', 'deprecated'][index % 3],
        criticality: ['low', 'medium', 'high', 'critical'][index % 4],
        stack: [{ name: 'ubuntu', version: '24.04 LTS' }],
        cloud_account_id: hostAccounts[index % hostAccounts.length].id,
        owner_team_id: index % 2 === 0 ? team.id : null,
      };
    }),
  ])
    await add('Host', input);
  for (const input of [
    {
      name: 'Исходный код платформы заказов',
      slug: 'shop-platform',
      url: 'https://git.example.com/commerce/shop-platform',
      kind: 'application',
      default_branch: 'main',
      description: 'Общий репозиторий компонентов платформы заказов.',
      external_keys: [{ key: 'gitlab:project/1001' }],
    },
    {
      name: 'Конфигурация production-кластеров',
      slug: 'production-gitops',
      url: 'https://git.example.com/platform/production-gitops',
      kind: 'gitops',
      default_branch: 'main',
    },
  ])
    await add('Repository', input);
  const shop = hostAccounts[0];
  const host = await getEntityBySlug(pool, 'Host', 'analytics-01');
  const cluster = {
    name: 'SHOP Production Kubernetes',
    slug: 'k8s-prod',
    description: 'Рабочий кластер витрины и общих компонентов SHOP.',
    management: 'managed',
    cloud_account_id: shop.id,
    cloud_scope: 'Продукт SHOP / production',
    stack: [{ name: 'kubernetes', version: '1.31' }],
  };
  await add('KubernetesCluster', cluster);
  const { id: clusterId } = await getEntityBySlug(
    pool,
    'KubernetesCluster',
    cluster.slug,
  );
  for (const input of [
    {
      name: 'SHOP PostgreSQL',
      slug: 'shop-postgres',
      kind: 'postgres',
      description: 'Управляемый кластер данных заказов и отчётности.',
      cloud_account_id: shop.id,
      cloud_scope: 'Продукт SHOP / production',
      criticality: 'high',
      stack: [{ name: 'postgres', version: '16.4' }],
      external_keys: [{ key: 'yc-shop:managed-postgres/shop-postgres-demo' }],
    },
    {
      name: 'Общий Redis для витрины и обработки заказов',
      slug: 'shared-redis',
      kind: 'redis',
      description: 'Общий ресурс для кэша и очередей платформы SHOP.',
      owner_team_id: team.id,
      host_id: host.id,
      stack: [{ name: 'redis', version: '7.4' }],
    },
    {
      name: 'Очередь событий SHOP',
      slug: 'shop-event-queue',
      kind: 'rabbitmq',
      description: 'Очередь для передачи событий об изменениях заказов.',
      kubernetes_cluster_id: clusterId,
    },
    { name: 'Архив отчётов', slug: 'report-archive', kind: 's3' },
  ])
    await add('DataResource', input);
  for (const input of [
    {
      name: 'Postbox',
      slug: 'postbox',
      description: 'Внешний сервис отправки транзакционных писем.',
      owner_team_id: team.id,
      links: [
        {
          title: 'Документация Postbox',
          url: 'https://yandex.cloud/ru/docs/postbox/',
        },
      ],
    },
    {
      name: 'OPERA API',
      slug: 'opera-api',
      description: 'Внешний интерфейс получения сведений о бронированиях.',
      organization_id: organization.id,
      external_keys: [{ key: 'opera:booking-api' }],
    },
  ])
    await add('ExternalDependency', input);
  console.log('Демоданные каталога созданы; существующие записи пропущены');
}
