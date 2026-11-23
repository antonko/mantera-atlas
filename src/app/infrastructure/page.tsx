import { Suspense } from 'react';
import { CreateEntityButton } from '@/components/catalog/create-entity-button';
import { catalogTitles } from '@/components/catalog/page-metadata';
import { AccountList } from '@/components/cloud-accounts/account-list';
import { LoadError } from '@/components/cloud-accounts/load-error';
import { ContentState } from '@/components/ui/content-state';
import { PageHeader } from '@/components/ui/page-header';
import { getDatabasePool } from '@/server/db/client';
import { getListSummaries } from '@/server/domain/catalog';
import { listQuerySchema } from '@/server/domain/cloud-account-schema';
import { listCloudAccounts } from '@/server/domain/cloud-accounts';
import { reportPublicError } from '@/server/domain/errors';

const title = catalogTitles.CloudAccount;
export const metadata = { title };

export const dynamic = 'force-dynamic';
export default function Infrastructure({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <>
      <PageHeader title={title}>
        <CreateEntityButton type="CloudAccount" />
      </PageHeader>
      <section>
        <Suspense
          fallback={
            <ContentState
              kind="loading"
              title="Загружаем аккаунты"
              description="Читаем данные каталога"
            />
          }
        >
          <AccountResults searchParams={searchParams} />
        </Suspense>
      </section>
    </>
  );
}

async function AccountResults({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  try {
    const { create: _create, ...params } = await searchParams;
    const query = listQuerySchema.parse(params);
    const pool = getDatabasePool();
    const data = await listCloudAccounts(pool, query);
    return (
      <AccountList
        data={data}
        summaries={await getListSummaries(pool, 'CloudAccount', data.items)}
      />
    );
  } catch (error) {
    return (
      <LoadError
        message={
          reportPublicError(error, 'PAGE_LOAD_FAILED', 'infrastructure').error
            .message
        }
      />
    );
  }
}
