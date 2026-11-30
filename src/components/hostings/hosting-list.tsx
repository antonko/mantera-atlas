'use client';
import { Badge, Button, Group, Pagination, Text } from '@mantine/core';
import { MapPinIcon } from '@phosphor-icons/react/dist/ssr/MapPin';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { z } from 'zod';
import {
  AttentionBadge,
  ListRelations,
  ListResponsibility,
  ListStatus,
  OrganizationLink,
} from '@/components/catalog/list-context';
import type { ListSummary } from '@/server/domain/catalog';
import {
  type entityQuerySchemas,
  organizationLabels,
} from '@/server/domain/catalog-schema';
import type { hostingListSchema } from '@/server/domain/hosting-schema';
import { ContentState } from '../ui/content-state';
import styles from './hostings.module.css';
import { hostingKindLabels } from './labels';

type HostingQuery = z.output<typeof entityQuerySchemas.Hosting>;

export function HostingList({
  data,
  archive,
  attention,
  summaries,
}: {
  data: z.infer<typeof hostingListSchema>;
  archive: HostingQuery['archive'];
  attention: HostingQuery['attention'];
  summaries: Record<string, ListSummary>;
}) {
  const router = useRouter();
  const filter = [
    archive === 'active'
      ? 'Вне архива'
      : archive === 'archived'
        ? 'В архиве'
        : null,
    attention === 'required'
      ? 'Требуют внимания'
      : attention === 'clear'
        ? 'Без отметки'
        : null,
  ]
    .filter(Boolean)
    .join(' · ');
  function pageHref(page: number) {
    const params = new URLSearchParams({
      page_size: String(data.page_size),
      page: String(page),
    });
    if (archive !== 'all') params.set('archive', archive);
    if (attention) params.set('attention', attention);
    return `/hostings?${params}`;
  }

  return (
    <div className={styles.stack}>
      <Group gap="sm">
        <Text size="sm" c="dimmed">
          Всего: {data.total}
        </Text>
        {filter && (
          <>
            <Badge color="gray" tt="none">
              {filter}
            </Badge>
            <Link href="/hostings">Сбросить фильтры</Link>
          </>
        )}
      </Group>
      {data.items.length === 0 ? (
        <>
          <ContentState
            kind="empty"
            title={
              data.total
                ? 'На этой странице нет площадок'
                : 'Площадки не найдены'
            }
            description={
              data.total
                ? 'Вернитесь к первой странице списка.'
                : filter
                  ? 'Сбросьте фильтры, чтобы увидеть все площадки.'
                  : 'Создайте площадку, чтобы наполнить каталог.'
            }
          />
          {data.total > 0 && (
            <Button
              component={Link}
              href={pageHref(1)}
              variant="default"
              style={{ alignSelf: 'center' }}
            >
              К первой странице
            </Button>
          )}
        </>
      ) : (
        <div className={styles.list}>
          {data.items.map((hosting) => (
            <article key={hosting.id} className={styles.item}>
              <Group gap="sm">
                <Badge
                  color="gray"
                  leftSection={<MapPinIcon size={16} aria-hidden="true" />}
                >
                  {hosting.hosting_kind
                    ? hostingKindLabels[hosting.hosting_kind]
                    : 'Тип не указан'}
                </Badge>
                <Badge variant="outline" color="gray">
                  {hosting.provider}
                </Badge>
                {hosting.needs_attention && <AttentionBadge />}
                <ListStatus
                  lifecycle={hosting.lifecycle}
                  criticality={hosting.criticality}
                  archived={!!hosting.archived_at}
                />
              </Group>
              <strong>
                <Link href={`/hostings/${hosting.slug}`}>{hosting.name}</Link>
              </strong>
              <code>{hosting.slug}</code>
              <Text size="sm">
                Идентификатор: {hosting.hosting_identifier || 'Не указан'}
              </Text>
              <Text size="sm">
                {organizationLabels.Hosting}:{' '}
                <OrganizationLink
                  organization={summaries[hosting.id].organization}
                />
              </Text>
              {hosting.description?.trim() && (
                <Text
                  size="sm"
                  c="dimmed"
                  lineClamp={2}
                  title={hosting.description}
                >
                  {hosting.description}
                </Text>
              )}
              <div className={styles.listContext}>
                <ListResponsibility
                  value={summaries[hosting.id].responsibility}
                />
                <Group gap="md" mt="sm">
                  <ListRelations
                    href={`/hostings/${hosting.slug}`}
                    count={summaries[hosting.id].hosts}
                    label="Серверы"
                  />
                  <ListRelations
                    href={`/hostings/${hosting.slug}`}
                    count={summaries[hosting.id].relations}
                  />
                </Group>
              </div>
            </article>
          ))}
        </div>
      )}
      {data.total > data.page_size && (
        <Pagination
          aria-label="Страницы площадок"
          value={data.page}
          total={Math.ceil(data.total / data.page_size)}
          onChange={(page) => router.push(pageHref(page))}
        />
      )}
    </div>
  );
}
