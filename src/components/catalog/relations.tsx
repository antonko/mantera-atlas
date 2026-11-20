import { Anchor, Badge, Group, Stack, Text, Title } from '@mantine/core';
import { ArrowDownLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowDownLeft';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { UsersIcon } from '@phosphor-icons/react/dist/ssr/Users';
import Link from 'next/link';
import type { ReactNode } from 'react';
import ui from '@/components/ui/ui.module.css';
import type { Relations } from '@/server/domain/catalog';
import { entityLabels, entityPaths } from '@/server/domain/catalog-schema';
import { ListResponsibility } from './list-context';
import styles from './object.module.css';
import { ObjectIcon } from './object-icon';

const relationLabels: Record<string, string> = {
  belongs_to_organization: 'Организация',
  hosted_in: 'Размещён в аккаунте',
  legally_owned_by: 'Юридический владелец',
  owned_by: 'Владелец',
  runs_on: 'Работает на этой площадке',
};
const incomingLabels: Record<string, string> = {
  belongs_to_organization: 'Команда этой организации',
  hosted_in: 'Размещён в этом аккаунте',
  legally_owned_by: 'Принадлежит этой организации',
  owned_by: 'Владелец — эта команда',
  runs_on: 'Работает на этой площадке',
};

function RelationRow({
  row,
  incoming,
}: {
  row: Relations['incoming'][number];
  incoming: boolean;
}) {
  const type = incoming ? row.source_type : row.target_type;
  const name = incoming ? row.source_name : row.target_name;
  const slug = incoming ? row.source_slug : row.target_slug;
  const archived = incoming ? row.source_archived_at : row.target_archived_at;
  return (
    <li>
      <Anchor
        component={Link}
        href={`${entityPaths[type]}/${slug}`}
        className={styles.linkRow}
      >
        <ObjectIcon type={type} />
        <span className={styles.rowText}>
          <span className={styles.rowName}>{name}</span>
          <span className={styles.rowMeta}>
            {entityLabels[type]} · {slug}
          </span>
          <span className={styles.rowMeta}>
            {(incoming ? incomingLabels : relationLabels)[row.relation_type] ??
              row.relation_type}
            {archived ? ' · В архиве' : ''}
          </span>
        </span>
        <ArrowUpRightIcon size={18} aria-hidden="true" />
      </Anchor>
    </li>
  );
}

export function RelationsList({
  data,
  incomingOnly = false,
  grouped = false,
  outgoingAction,
  responsibility,
}: {
  data: Relations;
  incomingOnly?: boolean;
  grouped?: boolean;
  outgoingAction?: ReactNode;
  responsibility?: Relations['responsibility'];
}) {
  return (
    <Stack gap={grouped ? 0 : 'lg'}>
      {!incomingOnly && (
        <section className={ui.card}>
          <Group justify="space-between" mb="md">
            <Title order={2} className={styles.sectionTitle}>
              <ArrowUpRightIcon size={20} aria-hidden="true" />
              Исходящие связи <Badge color="gray">{data.outgoing.length}</Badge>
            </Title>
            {outgoingAction}
          </Group>
          {data.outgoing.length ? (
            <ul className={`${styles.linkList} ${styles.relationGrid}`}>
              {data.outgoing.map((row) => (
                <RelationRow
                  key={`${row.relation_type}-${row.target_id}`}
                  row={row}
                  incoming={false}
                />
              ))}
            </ul>
          ) : (
            <Text c="dimmed">Исходящие связи не указаны</Text>
          )}
          {responsibility && (
            <div className={styles.context}>
              <Title order={3} mb="sm" className={styles.sectionTitle}>
                <UsersIcon size={20} aria-hidden="true" />
                Ответственные
              </Title>
              <ListResponsibility value={responsibility} />
            </div>
          )}
        </section>
      )}
      <section className={ui.card}>
        <Group justify="space-between" mb="md">
          <Title order={2} className={styles.sectionTitle}>
            <ArrowDownLeftIcon size={20} aria-hidden="true" />
            Входящие связи <Badge color="gray">{data.incoming.length}</Badge>
          </Title>
        </Group>
        {data.incoming.length ? (
          <ul className={`${styles.linkList} ${styles.relationGrid}`}>
            {data.incoming.map((row) => (
              <RelationRow
                key={`${row.relation_type}-${row.source_id}`}
                row={row}
                incoming
              />
            ))}
          </ul>
        ) : (
          <Text c="dimmed">Входящих связей нет</Text>
        )}
      </section>
    </Stack>
  );
}
