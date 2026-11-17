import { Button } from '@mantine/core';
import { AccountList } from '@/components/cloud-accounts/account-list';
import { LoadError } from '@/components/cloud-accounts/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { getDatabasePool } from '@/server/db/client';
import { listQuerySchema } from '@/server/domain/cloud-account-schema';
import { listCloudAccounts } from '@/server/domain/cloud-accounts';
import { publicError } from '@/server/domain/errors';
export const dynamic = 'force-dynamic';
export default async function Infrastructure({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  let content: React.ReactNode;
  try {
    const query = listQuerySchema.parse(await searchParams);
    content = (
      <AccountList data={await listCloudAccounts(getDatabasePool(), query)} />
    );
  } catch (error) {
    content = <LoadError message={publicError(error).error.message} />;
  }
  return (
    <>
      <PageHeader title="Инфраструктура">
        <Button component="a" href="/hosts" variant="default">
          Серверы
        </Button>
        <Button component="a" href="/infrastructure/new">
          Создать аккаунт
        </Button>
      </PageHeader>
      <section>{content}</section>
    </>
  );
}
