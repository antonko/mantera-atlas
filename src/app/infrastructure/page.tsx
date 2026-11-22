import { CreateEntityButton } from '@/components/catalog/create-entity-button';
import { AccountList } from '@/components/cloud-accounts/account-list';
import { LoadError } from '@/components/cloud-accounts/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { getDatabasePool } from '@/server/db/client';
import { getListSummaries } from '@/server/domain/catalog';
import { listQuerySchema } from '@/server/domain/cloud-account-schema';
import { listCloudAccounts } from '@/server/domain/cloud-accounts';
import { reportPublicError } from '@/server/domain/errors';
export const dynamic = 'force-dynamic';
export default async function Infrastructure({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  let content: React.ReactNode;
  try {
    const { create: _create, ...params } = await searchParams;
    const query = listQuerySchema.parse(params);
    const pool = getDatabasePool();
    const data = await listCloudAccounts(pool, query);
    content = (
      <AccountList
        data={data}
        summaries={await getListSummaries(pool, 'CloudAccount', data.items)}
      />
    );
  } catch (error) {
    content = (
      <LoadError
        message={
          reportPublicError(error, 'PAGE_LOAD_FAILED', 'infrastructure').error
            .message
        }
      />
    );
  }
  return (
    <>
      <PageHeader title="Облачные аккаунты">
        <CreateEntityButton type="CloudAccount" />
      </PageHeader>
      <section>{content}</section>
    </>
  );
}
