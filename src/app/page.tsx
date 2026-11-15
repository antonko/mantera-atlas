import { ThemeToggle } from '../theme/theme-toggle';
import styles from './page.module.css';

export default function Home() {
  return (
    <div className={styles.page}>
      <a className={styles.skip} href="#main">
        Перейти к содержимому
      </a>
      <header className={styles.header}>
        <span className={styles.brand}>
          ATLAS<span className={styles.dot}>.</span>
        </span>
        <ThemeToggle />
      </header>
      <main id="main" className={styles.main} tabIndex={-1}>
        <div className={styles.card}>
          <span className={styles.label}>Подготовительный этап</span>
          <h1 className={styles.title}>Основа для Atlas</h1>
          <p className={styles.description}>
            Окружение для разработки каталога сервисов и инфраструктуры.
            Продуктовые функции появятся на следующих этапах.
          </p>
          <div className={styles.note}>
            <span className={styles.noteTitle}>Каталог ещё не реализован</span>
            <p>Объекты, связи и архитектурные схемы пока недоступны.</p>
          </div>
          <a className={styles.healthLink} href="/api/health">
            Проверить готовность окружения <span aria-hidden="true">↗</span>
          </a>
        </div>
        <p className={styles.caption}>Каталог разработки и DevOps</p>
      </main>
    </div>
  );
}
