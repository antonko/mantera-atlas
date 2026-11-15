import Link from 'next/link';
import { ContentState } from '../components/ui/content-state';
import { PageHeader } from '../components/ui/page-header';
import styles from '../components/ui/ui.module.css';

export default function NotFound() {
  return (
    <>
      <PageHeader
        title="Страница не найдена"
        description="Проверьте адрес или выберите раздел в навигации."
      />
      <section className={styles.card}>
        <ContentState
          kind="empty"
          title="Здесь пока ничего нет"
          description="Возможно, адрес изменился. Начните с обзора рабочего пространства."
        />
        <Link href="/" style={{ color: 'var(--atlas-link)' }}>
          Перейти к обзору
        </Link>
      </section>
    </>
  );
}
