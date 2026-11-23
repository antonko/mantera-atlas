'use client';

import { Group, Text, Title } from '@mantine/core';
import styles from './ui.module.css';

export function PageHeader({
  title,
  description,
  children,
  preserveCase = false,
}: {
  title: string;
  description?: string;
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
          <Title
            order={1}
            className={preserveCase ? styles.objectTitle : undefined}
            mb={description ? 'sm' : 0}
          >
            {title}
          </Title>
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
