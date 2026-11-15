'use client';

import { Button, Loader, Stack, Text, Title } from '@mantine/core';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { TrayIcon } from '@phosphor-icons/react/dist/ssr/Tray';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import styles from './ui.module.css';

export function ContentState({
  kind,
  title,
  description,
  onRetry,
}: {
  kind: 'empty' | 'loading' | 'error' | 'success';
  title: string;
  description: string;
  onRetry?: () => void;
}) {
  const Icon =
    kind === 'error'
      ? WarningCircleIcon
      : kind === 'success'
        ? CheckCircleIcon
        : TrayIcon;
  return (
    <Stack
      align="center"
      gap="sm"
      className={styles.state}
      role={kind === 'error' ? 'alert' : 'status'}
      aria-busy={kind === 'loading'}
    >
      {kind === 'loading' ? (
        <Loader size={28} aria-label="Загрузка" />
      ) : (
        <Icon size={32} aria-hidden="true" />
      )}
      <Title order={3}>{title}</Title>
      <Text c="dimmed" size="sm" maw="28rem">
        {description}
      </Text>
      {onRetry && (
        <Button variant="default" mt="xs" onClick={onRetry}>
          Повторить
        </Button>
      )}
    </Stack>
  );
}
