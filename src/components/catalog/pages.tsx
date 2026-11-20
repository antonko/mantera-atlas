import { Button, Stack } from '@mantine/core';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AccountDetails } from '@/components/cloud-accounts/account-details';
import { LoadError } from '@/components/cloud-accounts/load-error';
import { ContentState } from '@/components/ui/content-state';
import { MarkdownContent } from '@/components/ui/markdown';
import { PageHeader } from '@/components/ui/page-header';
import { getDatabasePool } from '@/server/db/client';
import {
  getEntityBySlug,
  getEntityRelations,
  getListSummaries,
  listEntities,
  relationOptions,
} from '@/server/domain/catalog';
import { entityPaths, type ObjectType } from '@/server/domain/catalog-schema';
import { slugSchema } from '@/server/domain/cloud-account-schema';
import { DomainError, publicError } from '@/server/domain/errors';
import { EntityHistory } from './entity-history';
import { EntityList } from './entity-list';
export async function EntityPage({
  type,
  slug,
  tab,
}: {
  type: ObjectType;
  slug: string;
  tab?: string | string[];
}) {
  if (!slugSchema.safeParse(slug).success) notFound();
  try {
    const pool = getDatabasePool();
    const object = await getEntityBySlug(pool, type, slug);
    const relations = await getEntityRelations(pool, type, object);
    return (
      <AccountDetails
        key={object.id}
        account={object}
        type={type}
        relations={relations}
        description={
          object.description && (
            <MarkdownContent>{object.description}</MarkdownContent>
          )
        }
        history={
          tab === 'history' && (
            <Suspense
              fallback={
                <ContentState
                  kind="loading"
                  title="Загружаем историю"
                  description="Читаем события объекта."
                />
              }
            >
              <EntityHistory object={object} type={type} />
            </Suspense>
          )
        }
      />
    );
  } catch (error) {
    if (error instanceof DomainError && error.status === 404) notFound();
    return <LoadError message={publicError(error).error.message} />;
  }
}
export async function CatalogPage({
  type,
  query,
}: {
  type: Exclude<ObjectType, 'CloudAccount'>;
  query: Record<string, string | string[] | undefined>;
}) {
  if (type === 'Team') query = { page: query.page, page_size: query.page_size };
  let content: React.ReactNode;
  try {
    const pool = getDatabasePool();
    const data = await listEntities(pool, type, query);
    const [summaries, choices] = await Promise.all([
      getListSummaries(pool, type, data.items),
      type === 'Team' || type === 'Repository' || type === 'Organization'
        ? []
        : relationOptions(
            pool,
            type === 'ExternalDependency' ? ['Team'] : ['Team', 'CloudAccount'],
            data.items.flatMap((item) =>
              'host_id' in item
                ? [item.host_id, item.kubernetes_cluster_id].filter(
                    (id): id is string => id !== null,
                  )
                : [],
            ),
          ),
    ]);
    content = (
      <EntityList
        key={type}
        type={type}
        data={data}
        summaries={summaries}
        choices={choices}
        query={query}
      />
    );
  } catch (error) {
    const failure = publicError(error);
    content = (
      <Stack align="center" gap="sm">
        <LoadError message={failure.error.message} />
        {failure.status === 400 && Object.values(query).some(Boolean) && (
          <Button component="a" variant="default" href={entityPaths[type]}>
            Сбросить фильтры
          </Button>
        )}
      </Stack>
    );
  }
  return (
    <>
      <PageHeader
        title={
          {
            Team: 'Команды',
            Organization: 'Организации',
            Host: 'Серверы',
            Repository: 'Репозитории',
            KubernetesCluster: 'Kubernetes-кластеры',
            DataResource: 'Ресурсы данных',
            ExternalDependency: 'Внешние зависимости',
          }[type]
        }
      >
        <Button component="a" href={`${entityPaths[type]}/new`}>
          {
            {
              Team: 'Создать команду',
              Organization: 'Создать организацию',
              Host: 'Создать сервер',
              Repository: 'Создать репозиторий',
              KubernetesCluster: 'Создать Kubernetes-кластер',
              DataResource: 'Создать ресурс данных',
              ExternalDependency: 'Создать внешнюю зависимость',
            }[type]
          }
        </Button>
      </PageHeader>
      {content}
    </>
  );
}
