import { notFound } from 'next/navigation';
import { navigationLinks } from '@/components/shell/navigation';
import { ContentState } from '@/components/ui/content-state';
import { PageHeader } from '@/components/ui/page-header';
import styles from '@/components/ui/ui.module.css';

export function generateStaticParams() {
  return navigationLinks
    .filter(
      (item) =>
        item.href !== '/' &&
        ![
          '/infrastructure',
          '/changes',
          '/hosts',
          '/teams',
          '/organizations',
          '/products',
          '/services',
          '/repositories',
          '/data',
          '/external-dependencies',
          '/kubernetes-clusters',
        ].includes(item.href),
    )
    .map((item) => ({ section: item.href.slice(1) }));
}

function findSection(section: string) {
  return navigationLinks.find((entry) => entry.href === `/${section}`);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  return { title: findSection(section)?.label ?? 'Страница не найдена' };
}

export default async function Section({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  const item = findSection(section);
  if (!item) notFound();
  return (
    <>
      <PageHeader title={item.label} description={item.description} />
      <section className={styles.card}>
        <ContentState
          kind="empty"
          title="Раздел в разработке"
          description="Здесь появятся данные каталога. Пока можно изучить схему и форму в разделе «Основа интерфейса»."
        />
      </section>
    </>
  );
}
