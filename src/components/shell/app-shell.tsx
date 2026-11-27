'use client';

import { ActionIcon, Drawer, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { ListIcon } from '@phosphor-icons/react/dist/ssr/List';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { UserSession } from '@/server/db/auth';
import { ThemeToggle } from '@/theme/theme-toggle';
import { CatalogSpotlight } from './catalog-spotlight';
import { navigation, navigationLinks } from './navigation';
import styles from './shell.module.css';

function Brand() {
  return (
    <Link href="/" className={styles.brand} aria-label="Atlas — обзор">
      ATLAS<span>.</span>
    </Link>
  );
}

export function AppShell({
  children,
  user,
}: {
  children: React.ReactNode;
  user: UserSession;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [opened, { open, close }] = useDisclosure(false);
  const section =
    pathname === '/settings/mcp'
      ? { href: '/settings/mcp', label: 'Настройки MCP' }
      : navigationLinks.find(
          (item) =>
            item.href === pathname ||
            (item.href !== '/' && pathname.startsWith(`${item.href}/`)),
        );

  const renderLink = ({
    href,
    label,
    icon: Icon,
  }: (typeof navigationLinks)[number]) => (
    <Link
      key={href}
      href={href}
      className={styles.navLink}
      aria-current={
        pathname === href || (href !== '/' && pathname.startsWith(`${href}/`))
          ? 'page'
          : undefined
      }
      onClick={close}
    >
      <Icon size={20} aria-hidden="true" />
      <span>{label}</span>
    </Link>
  );
  const links = (mobile = false) => (
    <nav
      aria-label={mobile ? 'Мобильная навигация' : 'Основная навигация'}
      className={styles.nav}
    >
      {navigation.map((item) =>
        'children' in item ? (
          'label' in item ? (
            <section key={item.label} aria-label={item.label}>
              <h2 className={styles.navLabel}>{item.label}</h2>
              {item.children.map(renderLink)}
            </section>
          ) : (
            <div key={item.children[0].href} className={styles.navSeparated}>
              {item.children.map(renderLink)}
            </div>
          )
        ) : (
          renderLink(item)
        ),
      )}
    </nav>
  );

  const account = (
    <section className={styles.sideFoot} aria-label="Учётная запись">
      <div className={styles.accountIdentity}>
        <Text size="sm" c="dimmed">
          Вы вошли как
        </Text>
        <Text size="sm" fw={500} className={styles.accountName}>
          {user.display_name}{' '}
          <Text component="span" size="sm" fw={400} c="dimmed">
            · {user.access_level === 'editor' ? 'Запись' : 'Чтение'}
          </Text>
        </Text>
      </div>
      <div className={styles.accountActions}>
        <Link
          href="/settings/mcp"
          className={styles.accountAction}
          aria-current={pathname === '/settings/mcp' ? 'page' : undefined}
          onClick={close}
        >
          Настройки MCP
        </Link>
        <form action="/auth/logout" method="post">
          <button type="submit" className={styles.accountAction}>
            Выйти
          </button>
        </form>
      </div>
    </section>
  );
  return (
    <div className={styles.shell}>
      <a href="#main" className={styles.skip}>
        Перейти к содержимому
      </a>
      <aside className={styles.sidebar}>
        <div className={styles.brandBlock}>
          <Brand />
          <Text size="sm" c="dimmed">
            Каталог архитектуры
          </Text>
        </div>
        {links()}
        {account}
      </aside>
      <div className={styles.workspace}>
        <header className={styles.header}>
          <div className={styles.mobileBrand}>
            <ActionIcon
              variant="default"
              size="lg"
              aria-label="Открыть навигацию"
              aria-expanded={opened}
              onClick={open}
            >
              <ListIcon size={20} />
            </ActionIcon>
            <Brand />
          </div>
          <nav className={styles.context} aria-label="Хлебные крошки">
            <Link href="/">Рабочее пространство</Link>
            <span aria-hidden="true">/</span>
            {section && pathname !== section.href ? (
              <Link href={section.href}>{section.label}</Link>
            ) : (
              <strong aria-current="page">{section?.label ?? 'Atlas'}</strong>
            )}
          </nav>
          <div className={styles.headerActions}>
            <CatalogSpotlight
              onNavigate={(href) => {
                close();
                const event = new CustomEvent('atlas:navigate', {
                  detail: { href },
                  cancelable: true,
                });
                if (window.dispatchEvent(event)) router.push(href);
              }}
            />
            <ThemeToggle />
          </div>
        </header>
        <main id="main" tabIndex={-1} className={styles.main}>
          {children}
        </main>
        <footer className={styles.footer}>
          <span>© Mantera Digital</span>
        </footer>
      </div>
      <Drawer
        opened={opened}
        onClose={close}
        title="Разделы Atlas"
        size="19rem"
        closeButtonProps={{ 'aria-label': 'Закрыть навигацию' }}
      >
        {links(true)}
        {account}
      </Drawer>
    </div>
  );
}
