'use client';

import { Badge, Group, Text, Title } from '@mantine/core';
import styles from './ui.module.css';

export function PageHeader({
  title,
  description,
  demo = false,
  children,
  preserveCase = false,
}: {
  title: string;
  description?: string;
  demo?: boolean;
  preserveCase?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.pageHeader}>
      <Group
        justify="space-between"
        align={description ? 'flex-start' : 'center'}
        gap="md"
        wrap="wrap"
      >
        <div className={styles.heading}>
          <Group gap="sm" mb={description ? 'sm' : 0}>
            <Title
              order={1}
              className={preserveCase ? styles.objectTitle : undefined}
            >
              {title}
            </Title>
            {demo && <Badge color="gray">Демо</Badge>}
          </Group>
          {description && (
            <Text c="dimmed" maw="44rem">
              {description}
            </Text>
          )}
        </div>
        {children}
      </Group>
    </div>
  );
}
