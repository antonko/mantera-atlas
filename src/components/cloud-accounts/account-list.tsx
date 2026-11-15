'use client';
import {
  Badge,
  Button,
  Group,
  Pagination,
  Select,
  Text,
  TextInput,
} from '@mantine/core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { z } from 'zod';
import type {
  accountListSchema,
  listQuerySchema,
} from '../../server/domain/cloud-account-schema';
import { ContentState } from '../ui/content-state';
import styles from './accounts.module.css';
import { lifecycleLabels, options, providerLabels } from './labels';
export function AccountList({
  data,
  query,
}: {
  data: z.infer<typeof accountListSchema>;
  query: z.infer<typeof listQuerySchema>;
}) {
  const router = useRouter();
  return (
    <div className={styles.stack}>
      <form action="/infrastructure" method="get" className={styles.filters}>
        <TextInput
          name="q"
          label="Поиск по названию или slug"
          defaultValue={query.q}
          maxLength={200}
        />
        <Select
          name="provider"
          label="Площадка"
          defaultValue={query.provider ?? ''}
          data={[
            { value: '', label: 'Все площадки' },
            ...options(providerLabels),
          ]}
          allowDeselect={false}
        />
        <Select
          name="archived"
          label="Архив"
          defaultValue={query.archived}
          data={[
            { value: 'active', label: 'Без архива' },
            { value: 'all', label: 'Все аккаунты' },
            { value: 'archived', label: 'Только архив' },
          ]}
          allowDeselect={false}
        />
        <Button variant="default" type="submit">
          Применить
        </Button>
      </form>
      <Text size="sm" c="dimmed">
        Найдено: {data.total}
      </Text>
      {data.items.length === 0 ? (
        <ContentState
          kind="empty"
          title={
            data.total
              ? 'На этой странице нет аккаунтов'
              : 'Аккаунты не найдены'
          }
          description="Создайте аккаунт или измените фильтры."
        />
      ) : (
        <div className={styles.list}>
          {data.items.map((account) => (
            <Link
              href={`/infrastructure/${account.slug}`}
              key={account.id}
              className={styles.item}
            >
              <Group gap="sm">
                <Badge color="gray">{providerLabels[account.provider]}</Badge>
                <Badge color={account.archived_at ? 'gray' : 'blue'}>
                  {account.archived_at
                    ? 'В архиве'
                    : lifecycleLabels[account.lifecycle]}
                </Badge>
              </Group>
              <strong>{account.name}</strong>
              <code>{account.slug}</code>
              <Text size="sm" c="dimmed">
                {account.description || 'Без описания'}
              </Text>
            </Link>
          ))}
        </div>
      )}
      {data.total > data.page_size && (
        <Pagination
          aria-label="Страницы аккаунтов"
          value={data.page}
          total={Math.ceil(data.total / data.page_size)}
          onChange={(page) => {
            const params = new URLSearchParams(window.location.search);
            params.set('page', String(page));
            router.push(`/infrastructure?${params}`);
          }}
        />
      )}
    </div>
  );
}
