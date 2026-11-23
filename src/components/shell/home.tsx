'use client';

import { Text, Title } from '@mantine/core';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/page-header';
import styles from '@/components/ui/ui.module.css';
import { navigationLinks } from './navigation';

const sections = navigationLinks.filter((item) => item.href !== '/');

export default function Home({ title }: { title: string }) {
  return (
    <>
      <PageHeader
        title={title}
        description="Продукты, сервисы и инфраструктура. Одно пространство для понимания того, как всё связано."
      />
      <div className={styles.threeColumns}>
        {sections.map(({ href, label, description, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={`${styles.card} ${styles.cardLink}`}
          >
            <span className={styles.iconTile}>
              <Icon size={24} aria-hidden="true" />
            </span>
            <Title order={3}>{label}</Title>
            <Text size="sm" c="dimmed">
              {description}
            </Text>
            <span className={styles.linkText}>
              Открыть
              <ArrowUpRightIcon size={18} aria-hidden="true" />
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
