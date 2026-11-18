import type { Pool } from 'pg';
import { createEntity, getEntityBySlug } from '../domain/catalog';
import { createCloudAccount } from '../domain/cloud-accounts';
import { DomainError } from '../domain/errors';

export async function seed(pool: Pool) {
  const context = { origin: 'import' as const, actor_label: 'seed' };
  for (const input of [
    {
      name: 'Платформа',
      slug: 'platform',
      contact: 'platform@example.com',
    },
    { name: 'Команда SHOP', slug: 'shop-team', contact: 'shop@example.com' },
  ]) {
    try {
      await createEntity(pool, 'Team', input, context);
    } catch (error) {
      if (
        !(error instanceof DomainError && error.body.code === 'SLUG_CONFLICT')
      )
        throw error;
    }
  }
  const team = await getEntityBySlug(pool, 'Team', 'platform');
  const accounts = [
    {
      name: 'YC SHOP',
      slug: 'yc-shop',
      provider: 'yandex-cloud',
      description: 'Production-аккаунт продукта SHOP',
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
  for (const account of accounts) {
    try {
      await createCloudAccount(
        pool,
        { ...account, owner_team_id: team.id },
        {
          origin: 'import',
          actor_label: 'seed',
        },
      );
    } catch (error) {
      if (
        !(error instanceof DomainError && error.body.code === 'SLUG_CONFLICT')
      )
        throw error;
    }
  }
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
  ]) {
    try {
      await createEntity(pool, 'Host', input, context);
    } catch (error) {
      if (
        !(error instanceof DomainError && error.body.code === 'SLUG_CONFLICT')
      )
        throw error;
    }
  }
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
  ]) {
    try {
      await createEntity(pool, 'Repository', input, context);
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
  console.log(
    'Демо-команды, аккаунты, серверы и репозитории созданы; существующие записи пропущены',
  );
}
