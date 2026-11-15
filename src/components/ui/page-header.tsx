'use client';

import { Badge, Group, Text, Title } from '@mantine/core';
import Link from 'next/link';
import styles from './ui.module.css';

export function PageHeader({
  title,
  description,
  demo = false,
  children,
}: {
  title: string;
  description: string;
  demo?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.pageHeader}>
      <div className={styles.eyebrow}>
        <Link href="/">Atlas</Link>
        <span aria-hidden="true">/</span>
        <span>{demo ? 'Основа интерфейса' : 'Рабочее пространство'}</span>
      </div>
      <Group justify="space-between" align="flex-start" gap="md" wrap="wrap">
        <div className={styles.heading}>
          <Group gap="sm" mb="sm">
            <Title order={1}>{title}</Title>
            {demo && <Badge color="gray">Демо</Badge>}
          </Group>
          <Text c="dimmed" maw="44rem">
            {description}
          </Text>
        </div>
        {children}
      </Group>
    </div>
  );
}
