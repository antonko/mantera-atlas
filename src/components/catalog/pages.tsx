import { Button, Stack } from '@mantine/core';
import { notFound } from 'next/navigation';
import { AccountDetails } from '@/components/cloud-accounts/account-details';
import { AccountEditor } from '@/components/cloud-accounts/account-editor';
import { LoadError } from '@/components/cloud-accounts/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { getDatabasePool } from '@/server/db/client';
import {
  getEntityBySlug,
  getListSummaries,
  getRelations,
  listEntities,
  relationOptions,
} from '@/server/domain/catalog';
import {
  entityFieldsSchemas,
  entityPaths,
  type ObjectType,
} from '@/server/domain/catalog-schema';
import { DomainError, publicError } from '@/server/domain/errors';
import { EntityList } from './entity-list';
export async function EntityPage({
  type,
  slug,
}: {
  type: ObjectType;
  slug?: string;
}) {
  try {
    const pool = getDatabasePool();
    const object = slug ? await getEntityBySlug(pool, type, slug) : null;
    const fields = entityFieldsSchemas[type].shape;
    const targets: ObjectType[] = [];
    if ('owner_team_id' in fields) targets.push('Team');
    if ('cloud_account_id' in fields) targets.push('CloudAccount');
    if (type === 'DataResource') targets.push('Host', 'KubernetesCluster');
    const relationChoices = targets.length
      ? relationOptions(pool, targets)
      : [];
    if (!object)
      return (
        <AccountEditor
          initial={null}
          type={type}
          choices={await relationChoices}
        />
      );
    const [relations, choices] = await Promise.all([
      getRelations(pool, type, object.id),
      relationChoices,
    ]);
    return (
      <AccountDetails
        key={object.id}
        account={object}
        type={type}
        relations={relations}
        relationChoices={choices}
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
    content = (
      <EntityList
        key={type}
        type={type}
        data={data}
        summaries={await getListSummaries(pool, type, data.items)}
        choices={
          type === 'Repository'
            ? []
            : await relationOptions(
                pool,
                type === 'ExternalDependency'
                  ? ['Team']
                  : ['Team', 'CloudAccount'],
                data.items.flatMap((item) =>
                  'host_id' in item
                    ? [item.host_id, item.kubernetes_cluster_id].filter(
                        (id): id is string => id !== null,
                      )
                    : [],
                ),
              )
        }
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
