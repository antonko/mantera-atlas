import { loadChanges } from '@/app/catalog/actions';
import { ChangesList } from '@/components/hostings/changes-list';
import { PageHeader } from '@/components/ui/page-header';
import styles from '@/components/ui/ui.module.css';
import { requirePage } from '@/server/auth/session';

const title = 'Изменения';
export const metadata = { title };

export const dynamic = 'force-dynamic';
export default async function Changes() {
  await requirePage();
  return (
    <>
      <PageHeader
        title={title}
        description="Изменения объектов и раскладок, их авторы и источники."
      />
      <section className={styles.card}>
        <ChangesList initial={loadChanges({})} />
      </section>
    </>
  );
}
