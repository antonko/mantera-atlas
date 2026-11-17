'use client';

import { ActionIcon, Button, Drawer, Kbd, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { Spotlight, spotlight } from '@mantine/spotlight';
import { ListIcon } from '@phosphor-icons/react/dist/ssr/List';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ThemeToggle } from '@/theme/theme-toggle';
import {
  foundationNavigation,
  navigation,
  navigationLinks,
} from './navigation';
import styles from './shell.module.css';

function Brand() {
  return (
    <Link href="/" className={styles.brand} aria-label="Atlas — обзор">
      ATLAS<span>.</span>
    </Link>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [opened, { open, close }] = useDisclosure(false);
  const section = [...navigationLinks, ...foundationNavigation].find(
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
      <Text className={styles.navLabel}>Каталог</Text>
      {navigation.map((item) =>
        'children' in item ? (
          <section key={item.label} aria-label={item.label}>
            <Text
              component="h2"
              className={styles.navLabel}
              mt="sm"
              mb={0}
              fw={400}
            >
              {item.label}
            </Text>
            <div className={styles.navChildren}>
              {item.children.map(renderLink)}
            </div>
          </section>
        ) : (
          renderLink(item)
        ),
      )}
    </nav>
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
            Разработка и DevOps
          </Text>
        </div>
        {links()}
        <div className={styles.sideFoot}>
          <Text size="sm" c="dimmed">
            Единое пространство
            <br />
            для систем и их связей
          </Text>
        </div>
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
            <Button
              variant="default"
              className={styles.search}
              leftSection={<MagnifyingGlassIcon size={20} aria-hidden="true" />}
              onClick={spotlight.open}
              aria-label="Поиск разделов"
            >
              <span className={styles.searchLabel}>Найти раздел</span>
              <Kbd className={styles.shortcut}>⌘ / Ctrl K</Kbd>
            </Button>
            <ThemeToggle />
          </div>
        </header>
        <main id="main" tabIndex={-1} className={styles.main}>
          {children}
        </main>
        <footer className={styles.footer}>
          <span>
            Atlas <span aria-hidden="true">·</span> Каталог разработки и DevOps
          </span>
          <Link href="/ui">Основа интерфейса</Link>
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
      </Drawer>
      <Spotlight
        actions={[...navigationLinks, ...foundationNavigation].map(
          ({ href, label, description, icon: Icon }) => ({
            id: href,
            label,
            description,
            leftSection: <Icon size={20} aria-hidden="true" />,
            onClick: () => {
              close();
              const event = new CustomEvent('atlas:navigate', {
                detail: { href },
                cancelable: true,
              });
              if (window.dispatchEvent(event)) router.push(href);
            },
          }),
        )}
        shortcut={['mod + K']}
        nothingFound="Раздел не найден. Попробуйте другое название."
        searchProps={{
          placeholder: 'Поиск разделов, не объектов',
          'aria-label': 'Поиск разделов Atlas',
          leftSection: <MagnifyingGlassIcon size={20} aria-hidden="true" />,
        }}
      />
    </div>
  );
}
