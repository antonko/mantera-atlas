import type { Pool } from 'pg';
import { createCloudAccount } from '../domain/cloud-accounts';
import { DomainError } from '../domain/errors';

export async function seed(pool: Pool) {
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
      await createCloudAccount(pool, account, {
        origin: 'import',
        actor_label: 'seed',
      });
    } catch (error) {
      if (
        !(error instanceof DomainError && error.body.code === 'SLUG_CONFLICT')
      )
        throw error;
    }
  }
  console.log('Демо-аккаунты созданы; существующие slug пропущены');
}
