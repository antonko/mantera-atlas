import { Button, Stack } from '@mantine/core';
import { AccountList } from '../../components/cloud-accounts/account-list';
import { LoadError } from '../../components/cloud-accounts/load-error';
import { PageHeader } from '../../components/ui/page-header';
import styles from '../../components/ui/ui.module.css';
import { getDatabasePool } from '../../server/db/client';
import { listQuerySchema } from '../../server/domain/cloud-account-schema';
import { listCloudAccounts } from '../../server/domain/cloud-accounts';
import { publicError } from '../../server/domain/errors';
export const dynamic = 'force-dynamic';
export default async function Infrastructure({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  let content: React.ReactNode;
  try {
    const raw = { ...(await searchParams) };
    if (raw.provider === '') delete raw.provider;
    const query = listQuerySchema.parse(raw);
    content = (
      <AccountList
        data={await listCloudAccounts(getDatabasePool(), query)}
        query={query}
      />
    );
  } catch (error) {
    const failure = publicError(error);
    content = (
      <Stack>
        <LoadError message={failure.error.message} />
        {failure.status === 400 && (
          <Button component="a" href="/infrastructure" variant="default">
            Сбросить фильтры
          </Button>
        )}
      </Stack>
    );
  }
  return (
    <>
      <PageHeader
        title="Инфраструктура"
        description="Облачные аккаунты и площадки production-каталога. Хосты и кластеры появятся в следующих срезах."
      >
        <Button component="a" href="/infrastructure/new">
          Создать аккаунт
        </Button>
      </PageHeader>
      <section className={styles.card}>{content}</section>
    </>
  );
}
