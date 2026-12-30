import type { Pool } from 'pg';
import {
  createEntity,
  editableFields,
  getEntityBySlug,
  updateEntity,
} from '../domain/catalog';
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
      return await createEntity(pool, type, input, context);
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
      'Юридическое лицо отеля. Владеет площадкой и системой бронирования.',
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
  const hostings = [
    {
      name: 'YC SHOP',
      slug: 'yc-shop',
      hosting_kind: 'cloud-rental',
      provider: 'yandex-cloud',
      description: 'Production-площадка продукта SHOP',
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
      hosting_kind: 'cloud-rental',
      provider: 'yandex-cloud',
      description: 'Общая production-платформа',
    },
    {
      name: 'Selectel Production',
      slug: 'selectel-prod',
      hosting_kind: 'cloud-rental',
      provider: 'selectel',
      description: 'Серверы основной площадки',
      links: [{ title: 'Консоль', url: 'https://my.selectel.ru/' }],
    },
    {
      name: 'Собственная серверная',
      slug: 'own-datacenter',
      hosting_kind: 'owned',
      provider: 'Собственный ЦОД',
    },
  ];
  for (const hosting of hostings)
    await add('Hosting', { ...hosting, owner_team_id: team.id });
  const hosting = await getEntityBySlug(pool, 'Hosting', 'yc-platform');
  const demoHostings = await Promise.all(
    hostings.map(({ slug }) => getEntityBySlug(pool, 'Hosting', slug)),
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
      hosting_id: hosting.id,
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
        hosting_id: demoHostings[index % demoHostings.length].id,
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
  const shop = demoHostings[0];
  const host = await getEntityBySlug(pool, 'Host', 'analytics-01');
  const cluster = {
    name: 'SHOP Production Kubernetes',
    slug: 'k8s-prod',
    description: 'Рабочий кластер витрины и общих компонентов SHOP.',
    management: 'managed',
    hosting_id: shop.id,
    hosting_scope: 'Продукт SHOP / production',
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
      hosting_id: shop.id,
      hosting_scope: 'Продукт SHOP / production',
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
    await add('ExternalSystem', input);
  const [shopTeam, apiHost, repository, postgres, redis, postbox] =
    await Promise.all([
      getEntityBySlug(pool, 'Team', 'shop-team'),
      getEntityBySlug(pool, 'Host', 'shop-api-01'),
      getEntityBySlug(pool, 'Repository', 'shop-platform'),
      getEntityBySlug(pool, 'DataResource', 'shop-postgres'),
      getEntityBySlug(pool, 'DataResource', 'shared-redis'),
      getEntityBySlug(pool, 'ExternalSystem', 'postbox'),
    ]);
  await add('Product', {
    name: 'SHOP',
    slug: 'shop',
    description: 'Витрина и обработка заказов.',
    owner_team_id: shopTeam.id,
    customer_organization_id: organization.id,
  });
  const product = await getEntityBySlug(pool, 'Product', 'shop');
  await add('Service', {
    name: 'SHOP worker',
    slug: 'shop-worker',
    description: 'Асинхронная обработка заказов и отправка писем.',
    kind: 'worker',
    product_id: product.id,
    repositories: [{ repository_id: repository.id }],
    hosts: [
      { host_id: host.id, runtime: 'swarm' },
      { host_id: apiHost.id, runtime: 'docker' },
    ],
    data_resources: [
      {
        data_resource_id: redis.id,
        required: true,
        purpose: 'Очередь заказов',
      },
    ],
    integrations: [
      {
        external_system_id: postbox.id,
        required: false,
        protocol: 'http',
        purpose: 'Отправка уведомлений',
      },
    ],
  });
  const worker = await getEntityBySlug(pool, 'Service', 'shop-worker');
  await add('Environment', { slug: 'staging', name: 'Staging' });
  const createdApi = await add('Service', {
    name: 'SHOP API',
    slug: 'shop-api',
    description: 'API оформления и проверки заказов.',
    kind: 'api',
    product_id: product.id,
    stack: [{ name: 'node', version: '22' }],
    repositories: [{ repository_id: repository.id }],
    hosts: [{ host_id: apiHost.id, runtime: 'docker' }],
    clusters: [{ kubernetes_cluster_id: clusterId }],
    data_resources: [
      {
        data_resource_id: postgres.id,
        required: true,
        purpose: 'Состояние заказов',
      },
      { data_resource_id: redis.id, required: false, purpose: 'Кэш витрины' },
    ],
    dependencies: [{ depends_on_service_id: worker.id, required: true }],
    external_keys: [
      { key: 'argocd:application/shop-api', environment: 'production' },
      { key: 'k8s-prod:deployment/shop/shop-api', environment: 'production' },
    ],
  });
  if (createdApi && 'product_id' in createdApi) {
    await updateEntity(
      pool,
      'Service',
      createdApi.id,
      {
        ...editableFields('Service', createdApi),
        expected_revision: createdApi.revision,
        environment: 'staging',
        stack: [{ name: 'node', version: '24' }],
        hosts: [],
        clusters: [],
        dependencies: [],
        data_resources: [{ data_resource_id: redis.id, required: false }],
        environment_links: [
          { title: 'Staging', url: 'https://shop-staging.example.com/' },
        ],
      },
      context,
    );
  }
  const api = await getEntityBySlug(pool, 'Service', 'shop-api');
  await add('Service', {
    name: 'Витрина SHOP',
    slug: 'shop-web',
    description: 'Веб-интерфейс покупателей.',
    kind: 'frontend',
    product_id: product.id,
    clusters: [{ kubernetes_cluster_id: clusterId }],
    dependencies: [
      { depends_on_service_id: api.id, required: true, protocol: 'http' },
    ],
  });
  console.log('Демоданные каталога созданы; существующие записи пропущены');
}
