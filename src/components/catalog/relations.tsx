import { Anchor, Badge, Group, Stack, Text, Title } from '@mantine/core';
import { ArrowDownLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowDownLeft';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { UsersIcon } from '@phosphor-icons/react/dist/ssr/Users';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { runtimeLabels } from '@/components/cloud-accounts/labels';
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
  commissioned_by: 'Организация-заказчик',
  part_of: 'Входит в продукт',
  source_in: 'Исходный код',
  uses: 'Использует ресурс данных',
  integrates_with: 'Интегрируется с системой',
  depends_on: 'Зависит от сервиса',
};
const incomingLabels: Record<string, string> = {
  belongs_to_organization: 'Команда этой организации',
  hosted_in: 'Размещён в этом аккаунте',
  legally_owned_by: 'Принадлежит этой организации',
  owned_by: 'Владелец — эта команда',
  runs_on: 'Работает на этой площадке',
  commissioned_by: 'Продукт для этой организации',
  part_of: 'Сервис этого продукта',
  source_in: 'Код сервиса в этом репозитории',
  uses: 'Использует этот ресурс данных',
  integrates_with: 'Интегрируется с этой системой',
  depends_on: 'Зависит от этого сервиса',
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
  const attributes = [
    row.relation_type === 'runs_on' && row.source_type === 'Service'
      ? `Runtime: ${row.runtime ? (runtimeLabels[row.runtime as keyof typeof runtimeLabels] ?? row.runtime) : 'не указан'}`
      : null,
    ['uses', 'integrates_with', 'depends_on'].includes(row.relation_type)
      ? row.required === null
        ? 'Обязательность неизвестна'
        : row.required
          ? 'Обязательная'
          : 'Необязательная'
      : null,
    row.purpose,
    row.protocol,
  ].filter(Boolean);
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
          {attributes.length > 0 && (
            <span className={styles.rowMeta}>{attributes.join(' · ')}</span>
          )}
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

export function RelationRows({
  rows,
  incoming = false,
}: {
  rows: Relations['incoming'];
  incoming?: boolean;
}) {
  return (
    <ul className={`${styles.linkList} ${styles.relationGrid}`}>
      {rows.map((row) => (
        <RelationRow
          key={`${row.relation_type}-${incoming ? row.source_id : row.target_id}`}
          row={row}
          incoming={incoming}
        />
      ))}
    </ul>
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
            <RelationRows rows={data.outgoing} />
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
          <RelationRows rows={data.incoming} incoming />
        ) : (
          <Text c="dimmed">Входящих связей нет</Text>
        )}
      </section>
    </Stack>
  );
}
