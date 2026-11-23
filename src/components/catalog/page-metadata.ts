import type { Metadata } from 'next';
import { cache } from 'react';
import { getDatabasePool } from '@/server/db/client';
import { getEntityBySlug } from '@/server/domain/catalog';
import type { ObjectType } from '@/server/domain/catalog-schema';
import { slugSchema } from '@/server/domain/cloud-account-schema';
import { DomainError } from '@/server/domain/errors';

export const catalogTitles = {
  CloudAccount: 'Облачные аккаунты',
  Team: 'Команды',
  Organization: 'Организации',
  Product: 'Продукты',
  Service: 'Сервисы',
  Host: 'Серверы',
  Repository: 'Репозитории',
  KubernetesCluster: 'Kubernetes-кластеры',
  DataResource: 'Ресурсы данных',
  ExternalDependency: 'Внешние зависимости',
} satisfies Record<ObjectType, string>;

export const getPageEntity = cache((type: ObjectType, slug: string) =>
  getEntityBySlug(getDatabasePool(), type, slug),
);

export function entityMetadata(type: ObjectType) {
  return async ({
    params,
    searchParams,
  }: {
    params: Promise<{ slug: string }>;
    searchParams: Promise<{ tab?: string | string[] }>;
  }): Promise<Metadata> => {
    const [{ slug }, { tab }] = await Promise.all([params, searchParams]);
    if (!slugSchema.safeParse(slug).success)
      return { title: 'Страница не найдена' };

    try {
      const { name } = await getPageEntity(type, slug);
      const activeTab = Array.isArray(tab) ? tab[0] : tab;
      const tabTitle = getTabTitle(type, activeTab);
      return { title: tabTitle ? `${name} · ${tabTitle}` : name };
    } catch (error) {
      return {
        title:
          error instanceof DomainError && error.status === 404
            ? 'Страница не найдена'
            : catalogTitles[type],
      };
    }
  };
}

function getTabTitle(type: ObjectType, tab: string | undefined) {
  switch (tab) {
    case 'relations':
      return 'Связи';
    case 'history':
      return 'История';
    case 'diagram':
      return type === 'Product' || type === 'Service' ? 'Схема' : undefined;
    case 'impact':
      return type === 'Service' ? 'Влияние' : undefined;
  }
}
