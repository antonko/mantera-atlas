import { Suspense } from 'react';
import { CreateEntityButton } from '@/components/catalog/create-entity-button';
import { catalogTitles } from '@/components/catalog/page-metadata';
import { HostingList } from '@/components/hostings/hosting-list';
import { LoadError } from '@/components/hostings/load-error';
import { ContentState } from '@/components/ui/content-state';
import { PageHeader } from '@/components/ui/page-header';
import { requirePage } from '@/server/auth/session';
import { getDatabasePool } from '@/server/db/client';
import { getListSummaries } from '@/server/domain/catalog';
import { entityQuerySchemas } from '@/server/domain/catalog-schema';
import { reportPublicError } from '@/server/domain/errors';
import { listHostings } from '@/server/domain/hostings';

const title = catalogTitles.Hosting;
export const metadata = { title };

export const dynamic = 'force-dynamic';
export default async function HostingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const canEdit = (await requirePage()).access_level === 'editor';
  return (
    <>
      <PageHeader title={title}>
        {canEdit && <CreateEntityButton type="Hosting" />}
      </PageHeader>
      <section>
        <Suspense
          fallback={
            <ContentState
              kind="loading"
              title="Загружаем площадки"
              description="Читаем данные каталога"
            />
          }
        >
          <HostingResults searchParams={searchParams} />
        </Suspense>
      </section>
    </>
  );
}

async function HostingResults({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  try {
    const { create: _create, ...params } = await searchParams;
    const query = entityQuerySchemas.Hosting.omit({ q: true }).parse(params);
    const pool = getDatabasePool();
    const data = await listHostings(pool, query);
    return (
      <HostingList
        data={data}
        archive={query.archive}
        attention={query.attention}
        summaries={await getListSummaries(pool, 'Hosting', data.items)}
      />
    );
  } catch (error) {
    return (
      <LoadError
        message={
          reportPublicError(error, 'PAGE_LOAD_FAILED', 'hostings').error.message
        }
      />
    );
  }
}
