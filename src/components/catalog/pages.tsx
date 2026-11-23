import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ServiceImpactView } from '@/components/catalog/service-impact-view';
import { AccountDetails } from '@/components/cloud-accounts/account-details';
import { LoadError } from '@/components/cloud-accounts/load-error';
import { ProductDiagramView } from '@/components/diagrams/product-diagram-view';
import { ServiceDiagramView } from '@/components/diagrams/service-diagram-view';
import { ContentState } from '@/components/ui/content-state';
import { MarkdownContent } from '@/components/ui/markdown';
import { PageHeader } from '@/components/ui/page-header';
import { getDatabasePool } from '@/server/db/client';
import {
  getEntityRelations,
  getListSummaries,
  listEntities,
  type RelationOptions,
  relationOptions,
} from '@/server/domain/catalog';
import type { ObjectType } from '@/server/domain/catalog-schema';
import {
  listQuerySchema,
  slugSchema,
} from '@/server/domain/cloud-account-schema';
import { DomainError, reportPublicError } from '@/server/domain/errors';
import { CreateEntityButton } from './create-entity-button';
import { EntityHistory } from './entity-history';
import { type CatalogListResult, EntityList } from './entity-list';
import { catalogTitles, getPageEntity } from './page-metadata';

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
    const object = await getPageEntity(type, slug);
    const relations = await getEntityRelations(pool, type, object);
    return (
      <AccountDetails
        key={object.id}
        account={object}
        type={type}
        relations={relations}
        description={
          object.description?.trim() ? (
            <MarkdownContent>{object.description}</MarkdownContent>
          ) : null
        }
        diagram={
          type === 'Product' && tab === 'diagram' ? (
            <ProductDiagramView id={object.id} name={object.name} />
          ) : type === 'Service' && tab === 'diagram' ? (
            <ServiceDiagramView id={object.id} />
          ) : null
        }
        impact={
          type === 'Service' && tab === 'impact' ? (
            <Suspense
              fallback={
                <ContentState
                  kind="loading"
                  title="Считаем влияние"
                  description="Ищем сервисы и продукты, которых затронет отказ."
                />
              }
            >
              <ServiceImpactView id={object.id} />
            </Suspense>
          ) : null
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
    return (
      <LoadError
        message={
          reportPublicError(error, 'PAGE_LOAD_FAILED', 'catalog').error.message
        }
      />
    );
  }
}
export function CatalogPage({
  type,
  query: { create: _create, ...query },
}: {
  type: Exclude<ObjectType, 'CloudAccount'>;
  query: Record<string, string | string[] | undefined>;
}) {
  if (type === 'Team')
    query = {
      page: query.page,
      page_size: query.page_size,
      attention: query.attention,
    };
  const choices = getFilterChoices(type);
  const results = getCatalogResults(type, query, choices);
  const pageSize = listQuerySchema.shape.page_size.safeParse(query.page_size);
  return (
    <>
      <PageHeader title={catalogTitles[type]}>
        <CreateEntityButton type={type} />
      </PageHeader>
      <EntityList
        key={type}
        type={type}
        choices={choices}
        results={results}
        pageSize={
          pageSize.success
            ? pageSize.data
            : listQuerySchema.shape.page_size.parse(undefined)
        }
        query={query}
      />
    </>
  );
}

type CatalogType = Exclude<ObjectType, 'CloudAccount'>;

async function getFilterChoices(type: CatalogType) {
  const targets: ObjectType[] =
    type === 'Team' || type === 'Repository' || type === 'Organization'
      ? []
      : type === 'Service'
        ? ['Team', 'Product']
        : type === 'Product'
          ? ['Team', 'Organization']
          : type === 'ExternalDependency'
            ? ['Team']
            : ['Team', 'CloudAccount'];

  try {
    return {
      options: targets.length
        ? await relationOptions(getDatabasePool(), targets)
        : [],
    };
  } catch (error) {
    return {
      options: [],
      error: reportPublicError(error, 'PAGE_LOAD_FAILED', 'catalog-filters')
        .error.message,
    };
  }
}

async function getCatalogResults(
  type: CatalogType,
  query: Record<string, string | string[] | undefined>,
  choices: Promise<{ options: RelationOptions; error?: string }>,
): Promise<CatalogListResult> {
  try {
    const pool = getDatabasePool();
    const data = await listEntities(pool, type, query);
    const placementIds = data.items.flatMap((item) =>
      'host_id' in item
        ? [item.host_id ?? item.kubernetes_cluster_id].filter(
            (id): id is string => id !== null,
          )
        : [],
    );
    const [summaries, filterChoices, placements] = await Promise.all([
      getListSummaries(pool, type, data.items),
      choices,
      placementIds.length ? relationOptions(pool, [], placementIds) : [],
    ]);
    if (filterChoices.error)
      return { error: filterChoices.error, canReset: false };
    return {
      data,
      summaries,
      placements: [...filterChoices.options, ...placements],
    };
  } catch (error) {
    const failure = reportPublicError(error, 'PAGE_LOAD_FAILED', 'catalog');
    return {
      error: failure.error.message,
      canReset: failure.status === 400 && Object.values(query).some(Boolean),
    };
  }
}
