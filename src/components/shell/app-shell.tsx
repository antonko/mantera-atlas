'use client';

import { ActionIcon, Drawer, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { ListIcon } from '@phosphor-icons/react/dist/ssr/List';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { chatSection, chatTabs } from '@/chat/contract';
import { ChatPanel } from '@/components/chat/chat-panel';
import { type ChatPage, ChatPageContext } from '@/components/chat/page-context';
import type { UserSession } from '@/server/db/auth';
import { ThemeToggle } from '@/theme/theme-toggle';
import { CatalogSpotlight } from './catalog-spotlight';
import { mcpSettingsLink, navigation, navigationLinks } from './navigation';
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
  session,
  version,
}: {
  children: React.ReactNode;
  user: UserSession;
  session: string;
  version: string;
}) {
  const [page, setPage] = useState<ChatPage>();
  const pathname = usePathname();
  const router = useRouter();
  const [opened, { open, close }] = useDisclosure(false);
  const section =
    pathname === mcpSettingsLink.href
      ? mcpSettingsLink
      : navigationLinks.find(
          (item) =>
            item.href === pathname ||
            (item.href !== '/' && pathname.startsWith(`${item.href}/`)),
        );

  const chatPage = page?.href === pathname ? page : undefined;
  const chatSectionResult = chatSection.safeParse(section?.href);
  const chatLocation = [
    section?.label ?? 'Atlas',
    chatPage?.name,
    chatPage?.object.environment,
    chatPage?.object.tab && chatTabs[chatPage.object.tab],
  ]
    .filter(Boolean)
    .join(' · ');
  const renderLink = ({
    href,
    label,
    icon: Icon,
  }: Pick<(typeof navigationLinks)[number], 'href' | 'label' | 'icon'>) => (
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
      {renderLink(mcpSettingsLink)}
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
      <form
        action="/auth/logout"
        method="post"
        onSubmit={() => window.dispatchEvent(new Event('atlas:logout'))}
      >
        <button type="submit" className={styles.accountAction}>
          Выйти
        </button>
      </form>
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
            Каталог инфраструктуры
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
            <ChatPanel
              key={session}
              session={session}
              location={chatLocation}
              context={{
                section: chatSectionResult.success
                  ? chatSectionResult.data
                  : '/',
                object: chatPage?.object,
              }}
            />
            <ThemeToggle />
          </div>
        </header>
        <main id="main" tabIndex={-1} className={styles.main}>
          <ChatPageContext.Provider value={setPage}>
            {children}
          </ChatPageContext.Provider>
        </main>
        <footer className={styles.footer}>
          <a href="https://github.com/antonko/mantera-atlas">
            Исходный код на GitHub
          </a>
          <span>Версия {version}</span>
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
