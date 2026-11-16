'use client';
import { Badge, Button, Group, Pagination, Text } from '@mantine/core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { z } from 'zod';
import type { accountListSchema } from '@/server/domain/cloud-account-schema';
import { ContentState } from '../ui/content-state';
import styles from './accounts.module.css';
import { lifecycleLabels, providerLabels } from './labels';
export function AccountList({
  data,
}: {
  data: z.infer<typeof accountListSchema>;
}) {
  const router = useRouter();
  return (
    <div className={styles.stack}>
      <Text size="sm" c="dimmed">
        Всего: {data.total}
      </Text>
      {data.items.length === 0 ? (
        <>
          <ContentState
            kind="empty"
            title={
              data.total
                ? 'На этой странице нет аккаунтов'
                : 'Аккаунты не найдены'
            }
            description={
              data.total
                ? 'Вернитесь к первой странице списка.'
                : 'Создайте аккаунт, чтобы наполнить каталог.'
            }
          />
          {data.total > 0 && (
            <Button
              component={Link}
              href="/infrastructure"
              variant="default"
              style={{ alignSelf: 'center' }}
            >
              К первой странице
            </Button>
          )}
        </>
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
              <Text size="sm">
                ID / логин: {account.account_identifier || 'Не указан'}
              </Text>
              <Text size="sm">
                Юрлицо-плательщик: {account.billing_entity || 'Не указано'}
              </Text>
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
            const params = new URLSearchParams();
            params.set('page_size', String(data.page_size));
            params.set('page', String(page));
            router.push(`/infrastructure?${params}`);
          }}
        />
      )}
    </div>
  );
}
