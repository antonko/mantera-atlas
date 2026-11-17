'use client';
import { Badge, Button, Group, Pagination, Text } from '@mantine/core';
import { CloudIcon } from '@phosphor-icons/react/dist/ssr/Cloud';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { z } from 'zod';
import {
  ListRelations,
  ListResponsibility,
  ListStatus,
} from '@/components/catalog/list-context';
import type { ListSummary } from '@/server/domain/catalog';
import type { accountListSchema } from '@/server/domain/cloud-account-schema';
import { ContentState } from '../ui/content-state';
import styles from './accounts.module.css';
import { providerLabels } from './labels';
export function AccountList({
  data,
  summaries,
}: {
  data: z.infer<typeof accountListSchema>;
  summaries: Record<string, ListSummary>;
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
            <article key={account.id} className={styles.item}>
              <Group gap="sm">
                <Badge
                  color="gray"
                  leftSection={<CloudIcon size={16} aria-hidden="true" />}
                >
                  {providerLabels[account.provider]}
                </Badge>
                <ListStatus
                  lifecycle={account.lifecycle}
                  criticality={account.criticality}
                  archived={!!account.archived_at}
                />
              </Group>
              <strong>
                <Link href={`/infrastructure/${account.slug}`}>
                  {account.name}
                </Link>
              </strong>
              <code>{account.slug}</code>
              <Text size="sm">
                ID / логин: {account.account_identifier || 'Не указан'}
              </Text>
              <Text size="sm">
                Юрлицо-плательщик: {account.billing_entity || 'Не указано'}
              </Text>
              <Text
                size="sm"
                c="dimmed"
                lineClamp={2}
                title={account.description || undefined}
              >
                {account.description || 'Без описания'}
              </Text>
              <div className={styles.listContext}>
                <ListResponsibility
                  value={summaries[account.id].responsibility}
                />
                <Group gap="md" mt="sm">
                  <ListRelations
                    href={`/infrastructure/${account.slug}`}
                    count={summaries[account.id].hosts}
                    label="Серверы"
                  />
                  <ListRelations
                    href={`/infrastructure/${account.slug}`}
                    count={summaries[account.id].relations}
                  />
                </Group>
              </div>
            </article>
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
