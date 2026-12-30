import { loadChanges } from '@/app/catalog/actions';
import { ChangesList } from '@/components/hostings/changes-list';
import { PageHeader } from '@/components/ui/page-header';
import styles from '@/components/ui/ui.module.css';
import { requirePage } from '@/server/auth/session';

const title = 'Изменения';
export const metadata = { title };

export const dynamic = 'force-dynamic';
export default async function Changes({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePage();
  const params = await searchParams;
  const filters = Object.fromEntries(
    [
      'object_id',
      'object_type',
      'action',
      'origin',
      'actor_label',
      'from',
      'to',
    ].flatMap((k) =>
      typeof params[k] === 'string' && params[k] ? [[k, params[k]]] : [],
    ),
  );
  return (
    <>
      <PageHeader
        title={title}
        description="Изменения объектов и раскладок, их авторы и источники."
      />
      <section className={styles.card}>
        <ChangesList
          key={JSON.stringify(filters)}
          filters={filters}
          initial={loadChanges(filters)}
        />
      </section>
    </>
  );
}
