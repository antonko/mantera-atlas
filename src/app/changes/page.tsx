import { ChangesList } from '@/components/cloud-accounts/changes-list';
import { LoadError } from '@/components/cloud-accounts/load-error';
import { PageHeader } from '@/components/ui/page-header';
import styles from '@/components/ui/ui.module.css';
import { getDatabasePool } from '@/server/db/client';
import { listChanges } from '@/server/domain/cloud-accounts';
import { reportPublicError } from '@/server/domain/errors';
export const dynamic = 'force-dynamic';
export default async function Changes() {
  let content: React.ReactNode;
  try {
    content = <ChangesList initial={await listChanges(getDatabasePool())} />;
  } catch (error) {
    content = (
      <LoadError
        message={
          reportPublicError(error, 'PAGE_LOAD_FAILED', 'changes').error.message
        }
      />
    );
  }
  return (
    <>
      <PageHeader
        title="Изменения"
        description="История каталога: значения до и после, источник и неподтверждённая подпись инициатора."
      />
      <section className={styles.card}>{content}</section>
    </>
  );
}
