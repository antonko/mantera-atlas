import {
  Anchor,
  Badge,
  type BadgeProps,
  Group,
  Stack,
  Text,
} from '@mantine/core';
import { GraphIcon } from '@phosphor-icons/react/dist/ssr/Graph';
import { UsersIcon } from '@phosphor-icons/react/dist/ssr/Users';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import Link from 'next/link';
import {
  criticalityLabels,
  lifecycleLabels,
} from '@/components/hostings/labels';
import type { ListSummary } from '@/server/domain/catalog';
import { entityPaths } from '@/server/domain/catalog-schema';
import styles from './catalog.module.css';

export function OrganizationLink({
  organization,
}: {
  organization: ListSummary['organization'];
}) {
  return organization ? (
    <Anchor
      component={Link}
      href={`${entityPaths.Organization}/${organization.slug}`}
      inherit
    >
      {organization.name}
      {organization.archived_at ? ' (в архиве)' : ''}
    </Anchor>
  ) : (
    'Нет данных'
  );
}

export function ListResponsibility({
  value,
}: {
  value: ListSummary['responsibility'];
}) {
  return (
    <Stack gap={4} className={styles.responsibility}>
      {(['owner'] as const).map((role) => (
        <div key={role} className={styles.metaLine}>
          <UsersIcon size={16} aria-hidden="true" />
          <span>
            <span className={styles.muted}>Владелец: </span>
            {value[role] ? (
              <Link href={`/teams/${value[role].slug}`}>
                {value[role].name}
                {value[role].archived_at ? ' (в архиве)' : ''}
              </Link>
            ) : (
              'Не указан'
            )}
          </span>
        </div>
      ))}
      {value.inherited_from && (
        <Text size="sm" c="dimmed">
          Унаследовано от{' '}
          <Link
            href={`${entityPaths[value.inherited_from.object_type]}/${value.inherited_from.slug}`}
          >
            {value.inherited_from.name}
          </Link>
        </Text>
      )}
    </Stack>
  );
}

export function environmentLabel({
  name,
  slug,
}: {
  name: string;
  slug: string;
}) {
  return name.toLowerCase() === slug ? name : name + ' · ' + slug;
}
export function ListRelations({
  href,
  count,
  label = 'Связи',
  environment,
  archivedAt,
}: {
  href: string;
  count: number;
  label?: string;
  environment?: string;
  archivedAt?: string | null;
}) {
  if (archivedAt) return null;
  return (
    <Link
      href={`${href}?tab=relations${environment ? '&env=' + environment : ''}`}
      className={styles.relationLink}
    >
      <GraphIcon size={16} aria-hidden="true" /> {label} · {count}
    </Link>
  );
}

export function AttentionBadge({ mt }: { mt?: BadgeProps['mt'] }) {
  return (
    <Badge
      color="yellow"
      leftSection={<WarningCircleIcon size={14} aria-hidden="true" />}
      mt={mt}
    >
      Требует внимания
    </Badge>
  );
}

export function ListStatus({
  lifecycle,
  criticality,
  archived,
}: {
  lifecycle: keyof typeof lifecycleLabels;
  criticality: keyof typeof criticalityLabels | null;
  archived: boolean;
}) {
  return (
    <Group gap="xs">
      <Badge
        color={lifecycle === 'planned' ? 'blue' : 'gray'}
        variant={lifecycle === 'deprecated' ? 'outline' : 'light'}
        c={lifecycle === 'deprecated' ? 'var(--atlas-muted)' : undefined}
      >
        {lifecycleLabels[lifecycle]}
      </Badge>
      {criticality && (
        <Text size="sm" c="dimmed">
          Критичность: {criticalityLabels[criticality].toLowerCase()}
        </Text>
      )}
      {archived && <Badge color="gray">В архиве</Badge>}
    </Group>
  );
}
