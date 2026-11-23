import { loadChanges } from '@/app/catalog/actions';
import { ChangesList } from '@/components/cloud-accounts/changes-list';
import { PageHeader } from '@/components/ui/page-header';
import styles from '@/components/ui/ui.module.css';

const title = 'Изменения';
export const metadata = { title };

export const dynamic = 'force-dynamic';
export default function Changes() {
  return (
    <>
      <PageHeader
        title={title}
        description="История каталога: значения до и после, источник и неподтверждённая подпись инициатора."
      />
      <section className={styles.card}>
        <ChangesList initial={loadChanges({})} />
      </section>
    </>
  );
}
