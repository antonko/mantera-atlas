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
      tags: ['platform'],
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
      tags: ['production'],
      external_bindings: [
        {
          system: 'yandex-cloud',
          kind: 'cloud',
          external_id: 'demo-cloud-shop',
          url: 'https://console.yandex.cloud/',
        },
      ],
    },
    {
      name: 'YC Platform',
      slug: 'yc-platform',
      provider: 'yandex-cloud',
      description: 'Общая production-платформа',
      tags: ['platform'],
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
      tags: ['production'],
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
  console.log(
    'Демо-команды, аккаунты и серверы созданы; существующие slug пропущены',
  );
}
