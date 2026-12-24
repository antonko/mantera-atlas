import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ServiceImpactView } from '@/components/catalog/service-impact-view';
import { ProductDiagramView } from '@/components/diagrams/product-diagram-view';
import { ServiceDiagramView } from '@/components/diagrams/service-diagram-view';
import { EntityDetails } from '@/components/hostings/entity-details';
import { LoadError } from '@/components/hostings/load-error';
import { ContentState } from '@/components/ui/content-state';
import { MarkdownContent } from '@/components/ui/markdown';
import { PageHeader } from '@/components/ui/page-header';
import { requirePage } from '@/server/auth/session';
import { getDatabasePool } from '@/server/db/client';
import {
  environmentArchiveReason,
  getEntityRelations,
  getListSummaries,
  listEntities,
  type RelationOptions,
  relationOptions,
} from '@/server/domain/catalog';
import {
  configurations,
  type ObjectType,
  selectEnvironment,
} from '@/server/domain/catalog-schema';
import { DomainError, reportPublicError } from '@/server/domain/errors';
import { listQuerySchema, slugSchema } from '@/server/domain/hosting-schema';
import { CreateEntityButton } from './create-entity-button';
import { EntityHistory } from './entity-history';
import { type CatalogListResult, EntityList } from './entity-list';
import { catalogTitles, getPageEntity } from './page-metadata';

export async function EntityPage({
  type,
  slug,
  tab,
  environment: requested,
}: {
  type: ObjectType;
  slug: string;
  environment?: string;
  tab?: string | string[];
}) {
  const canEdit = (await requirePage()).access_level === 'editor';
  if (!slugSchema.safeParse(slug).success) notFound();
  try {
    const pool = getDatabasePool();
    const [raw, environments] = await Promise.all([
      getPageEntity(type, slug),
      type === 'Service' || type === 'Product'
        ? relationOptions(pool, ['Environment'])
        : [],
    ]);
    const options =
      'environment' in raw
        ? configurations(raw).map((c) => c.environment)
        : environments.map((e) => e.slug);
    if (requested && !options.includes(requested))
      return (
        <ContentState
          kind="error"
          title="Окружение не найдено"
          description="Проверьте ссылку или выберите действующее окружение в каталоге."
        />
      );
    const environment =
      requested || ('environment' in raw ? raw.environment : 'production');
    const object =
      'environment' in raw ? selectEnvironment(raw, environment) : raw;
    const relations = object.archived_at
      ? undefined
      : await getEntityRelations(pool, type, object);
    if (relations && type === 'Service') {
      relations.outgoing = relations.outgoing.filter(
        (r) => !r.environment || r.environment === environment,
      );
      relations.incoming = relations.incoming.filter(
        (r) => !r.target_environment || r.target_environment === environment,
      );
    }
    return (
      <EntityDetails
        archiveReason={
          canEdit && type === 'Environment' && !object.archived_at
            ? await environmentArchiveReason(pool, object.slug)
            : null
        }
        environment={environment}
        environments={environments}
        canEdit={canEdit}
        key={object.id + environment + String(!!object.archived_at)}
        entity={object}
        type={type}
        relations={relations}
        description={
          object.description?.trim() ? (
            <MarkdownContent>{object.description}</MarkdownContent>
          ) : null
        }
        diagram={
          !object.archived_at && type === 'Product' && tab === 'diagram' ? (
            <ProductDiagramView
              environment={environment}
              canEdit={canEdit}
              id={object.id}
              name={object.name}
            />
          ) : !object.archived_at && type === 'Service' && tab === 'diagram' ? (
            <ServiceDiagramView
              environment={environment}
              canEdit={canEdit}
              id={object.id}
            />
          ) : null
        }
        impact={
          !object.archived_at && type === 'Service' && tab === 'impact' ? (
            <Suspense
              key="impact"
              fallback={
                <ContentState
                  kind="loading"
                  title="Считаем влияние"
                  description="Ищем сервисы и продукты, которых затронет отказ."
                />
              }
            >
              <ServiceImpactView environment={environment} id={object.id} />
            </Suspense>
          ) : null
        }
        history={
          tab === 'history' && (
            <Suspense
              key="history"
              fallback={
                <ContentState
                  kind="loading"
                  title="Загружаем историю"
                  description="Читаем события объекта."
                />
              }
            >
              <EntityHistory
                canEdit={canEdit && !object.archived_at}
                object={object}
                type={type}
              />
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
export async function CatalogPage({
  type,
  query: { create: _create, ...query },
}: {
  type: Exclude<ObjectType, 'Hosting'>;
  query: Record<string, string | string[] | undefined>;
}) {
  const canEdit = (await requirePage()).access_level === 'editor';
  if (type === 'Team')
    query = {
      page: query.page,
      page_size: query.page_size,
      attention: query.attention,
      archive: query.archive,
    };
  const choices = getFilterChoices(type);
  const results = getCatalogResults(type, query, choices);
  const pageSize = listQuerySchema.shape.page_size.safeParse(query.page_size);
  return (
    <>
      <PageHeader title={catalogTitles[type]}>
        {canEdit && (
          <CreateEntityButton
            type={type}
            initialEnvironment={
              type === 'Service' &&
              typeof query.environment === 'string' &&
              slugSchema.safeParse(query.environment).success
                ? query.environment
                : undefined
            }
          />
        )}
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

type CatalogType = Exclude<ObjectType, 'Hosting'>;

async function getFilterChoices(type: CatalogType) {
  const targets: ObjectType[] =
    type === 'Environment' ||
    type === 'Team' ||
    type === 'Repository' ||
    type === 'Organization'
      ? []
      : type === 'Service'
        ? ['Team', 'Product', 'Environment']
        : type === 'Product'
          ? ['Team', 'Organization']
          : type === 'ExternalSystem'
            ? ['Team']
            : ['Team', 'Hosting'];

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
