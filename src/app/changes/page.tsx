import { loadChanges } from '@/app/catalog/actions';
import { ChangesList } from '@/components/cloud-accounts/changes-list';
import { PageHeader } from '@/components/ui/page-header';
import styles from '@/components/ui/ui.module.css';
export const dynamic = 'force-dynamic';
export default function Changes() {
  return (
    <>
      <PageHeader
        title="Изменения"
        description="История каталога: значения до и после, источник и неподтверждённая подпись инициатора."
      />
      <section className={styles.card}>
        <ChangesList initial={loadChanges({})} />
      </section>
    </>
  );
}
