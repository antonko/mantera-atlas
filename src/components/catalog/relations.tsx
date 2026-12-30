import { Anchor, Badge, Group, Stack, Text, Title } from '@mantine/core';
import { ArrowDownLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowDownLeft';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { UsersIcon } from '@phosphor-icons/react/dist/ssr/Users';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { runtimeLabels } from '@/components/hostings/labels';
import ui from '@/components/ui/ui.module.css';
import type { Relations } from '@/server/domain/catalog';
import { entityLabels, entityPaths } from '@/server/domain/catalog-schema';
import { ListResponsibility } from './list-context';
import styles from './object.module.css';
import { ObjectIcon } from './object-icon';

type Relation = Relations['incoming'][number];

const outgoingLabels: Record<string, string> = {
  belongs_to_organization: 'Организация команды',
  hosted_in: 'Площадку размещения',
  legally_owned_by: 'Юридический владелец',
  owned_by: 'Ответственная команда',
  runs_on: 'Площадки размещения',
  commissioned_by: 'Организация-заказчик',
  part_of: 'Продукт',
  source_in: 'Репозитории исходного кода',
  uses: 'Используемые ресурсы данных',
  integrates_with: 'Интеграции с внешними системами',
  depends_on: 'Сервисы, от которых зависит этот сервис',
};
const incomingLabels: Record<string, string> = {
  belongs_to_organization: 'Команды организации',
  hosted_in: 'Объекты на этой площадке',
  legally_owned_by: 'Объекты в собственности организации',
  owned_by: 'Объекты в ведении команды',
  runs_on: 'Объекты на этой площадке',
  commissioned_by: 'Продукты для этой организации',
  part_of: 'Сервисы продукта',
  source_in: 'Сервисы с кодом в этом репозитории',
  uses: 'Сервисы, использующие этот ресурс данных',
  integrates_with: 'Сервисы, интегрированные с этой системой',
  depends_on: 'Сервисы, которые зависят от этого сервиса',
};

function relationGroupLabel(row: Relation, incoming: boolean) {
  if (row.relation_type === 'runs_on') {
    if (incoming) {
      if (row.source_type === 'Service') return 'Размещённые сервисы';
      if (row.source_type === 'DataResource')
        return 'Размещённые ресурсы данных';
    } else {
      if (row.target_type === 'Host') return 'Размещение на серверах';
      if (row.target_type === 'KubernetesCluster')
        return 'Размещение в Kubernetes';
    }
  }
  if (incoming && row.relation_type === 'hosted_in') {
    if (row.source_type === 'Host') return 'Серверы на площадке';
    if (row.source_type === 'KubernetesCluster')
      return 'Кластеры Kubernetes на площадке';
    if (row.source_type === 'DataResource') return 'Ресурсы данных на площадке';
  }
  return (
    (incoming ? incomingLabels : outgoingLabels)[row.relation_type] ??
    row.relation_type
  );
}

function RelationRow({ row, incoming }: { row: Relation; incoming: boolean }) {
  const type = incoming ? row.source_type : row.target_type;
  const name = incoming ? row.source_name : row.target_name;
  const slug = incoming ? row.source_slug : row.target_slug;
  const archived = incoming ? row.source_archived_at : row.target_archived_at;
  const environment = incoming ? row.environment : row.target_environment;
  const attributes = [
    row.environment &&
      (row.target_environment && row.target_environment !== row.environment
        ? row.environment + ' → ' + row.target_environment
        : row.environment),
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
        href={`${entityPaths[type]}/${slug}${environment ? '?env=' + environment : ''}`}
        className={styles.linkRow}
      >
        <ObjectIcon type={type} />
        <span className={styles.rowText}>
          <span className={styles.rowName}>{name}</span>
          <span className={styles.rowMeta}>
            {entityLabels[type]} · {slug}
            {archived ? ' · В архиве' : ''}
          </span>
          {attributes.length > 0 && (
            <span className={styles.rowMeta}>{attributes.join(' · ')}</span>
          )}
        </span>
        <ArrowUpRightIcon size={18} aria-hidden="true" />
      </Anchor>
    </li>
  );
}

function RelationRows({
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
          key={`${row.environment}-${row.relation_type}-${incoming ? row.source_id : row.target_id}`}
          row={row}
          incoming={incoming}
        />
      ))}
    </ul>
  );
}

export function RelationGroups({
  rows,
  incoming = false,
  headingOrder = 3,
}: {
  rows: Relation[];
  incoming?: boolean;
  headingOrder?: 3 | 4;
}) {
  if (rows.length === 0) return null;

  const groups = new Map<string, Relation[]>();
  for (const row of rows) {
    const label = relationGroupLabel(row, incoming);
    const group = groups.get(label);
    if (group) group.push(row);
    else groups.set(label, [row]);
  }
  return (
    <div className={styles.relationGroups}>
      {Array.from(groups, ([label, group]) => (
        <section key={label}>
          <Title order={headingOrder} size="h5" mb={4}>
            {label}
          </Title>
          <RelationRows rows={group} incoming={incoming} />
        </section>
      ))}
    </div>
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
            <RelationGroups rows={data.outgoing} />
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
          <RelationGroups rows={data.incoming} incoming />
        ) : (
          <Text c="dimmed">Входящих связей нет</Text>
        )}
      </section>
    </Stack>
  );
}
