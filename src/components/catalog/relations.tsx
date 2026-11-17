import { Anchor, Stack, Text, Title } from '@mantine/core';
import Link from 'next/link';
import ui from '@/components/ui/ui.module.css';
import type { Relations } from '@/server/domain/catalog';
import { entityPaths } from '@/server/domain/catalog-schema';
export const relationLabels: Record<string, string> = {
  hosted_in: 'Размещён в аккаунте',
  owned_by: 'Владелец',
  operated_by: 'Эксплуатирует',
};
export function RelationsList({
  data,
  incomingOnly = false,
  grouped = false,
}: {
  data: Relations;
  incomingOnly?: boolean;
  grouped?: boolean;
}) {
  return (
    <Stack gap={grouped ? 0 : 'lg'}>
      {!incomingOnly && (
        <section className={ui.card}>
          <Title order={2} mb="md">
            Связи
          </Title>
          <Stack gap="sm">
            {data.outgoing.length ? (
              data.outgoing.map((row) => (
                <Text key={`${row.relation_type}-${row.target_id}`}>
                  {relationLabels[row.relation_type]}:{' '}
                  <Anchor
                    component={Link}
                    href={`${entityPaths[row.target_type]}/${row.target_slug}`}
                  >
                    {row.target_name}
                  </Anchor>
                  {row.target_archived_at ? ' (в архиве)' : ''}
                </Text>
              ))
            ) : (
              <Text c="dimmed">Исходящие связи не указаны</Text>
            )}
          </Stack>
          {(data.responsibility.owner || data.responsibility.operator) && (
            <Stack gap="xs" mt="md">
              <Title order={3}>Ответственные</Title>
              {data.responsibility.inherited_from && (
                <Text size="sm">
                  Унаследовано от{' '}
                  <Anchor
                    component={Link}
                    href={`/infrastructure/${data.responsibility.inherited_from.slug}`}
                  >
                    {data.responsibility.inherited_from.name}
                  </Anchor>
                </Text>
              )}
              {(['owner', 'operator'] as const).map((role) => {
                const team = data.responsibility[role];
                return (
                  <Text key={role}>
                    {role === 'owner' ? 'Владелец' : 'Эффективный эксплуатант'}:{' '}
                    {team ? (
                      <>
                        <Anchor component={Link} href={`/teams/${team.slug}`}>
                          {team.name}
                        </Anchor>
                        {team.archived_at ? ' (в архиве)' : ''}
                      </>
                    ) : (
                      'Не указан'
                    )}
                  </Text>
                );
              })}
            </Stack>
          )}
        </section>
      )}
      <section className={ui.card}>
        <Title order={2} mb="md">
          Входящие связи
        </Title>
        <Stack gap="sm">
          {data.incoming.length ? (
            data.incoming.map((row) => (
              <Text key={`${row.relation_type}-${row.source_id}`}>
                <Anchor
                  component={Link}
                  href={`${entityPaths[row.source_type]}/${row.source_slug}`}
                >
                  {row.source_name}
                </Anchor>
                {row.source_archived_at ? ' (в архиве)' : ''} ·{' '}
                {relationLabels[row.relation_type]}
              </Text>
            ))
          ) : (
            <Text c="dimmed">Входящих связей нет</Text>
          )}
        </Stack>
      </section>
    </Stack>
  );
}
