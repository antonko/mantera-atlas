'use client';

import {
  ActionIcon,
  Anchor,
  Badge,
  Group,
  Stack,
  Tabs,
  Text,
  Title,
} from '@mantine/core';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ClockCounterClockwise';
import { FileTextIcon } from '@phosphor-icons/react/dist/ssr/FileText';
import { GraphIcon } from '@phosphor-icons/react/dist/ssr/Graph';
import { InfoIcon } from '@phosphor-icons/react/dist/ssr/Info';
import { KeyIcon } from '@phosphor-icons/react/dist/ssr/Key';
import { LinkSimpleIcon } from '@phosphor-icons/react/dist/ssr/LinkSimple';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { WarningIcon } from '@phosphor-icons/react/dist/ssr/Warning';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useRef, useState, useTransition } from 'react';
import {
  AttentionBadge,
  ListResponsibility,
  ListStatus,
  OrganizationLink,
} from '@/components/catalog/list-context';
import presentation from '@/components/catalog/object.module.css';
import { ObjectIcon } from '@/components/catalog/object-icon';
import { RelationGroups, RelationsList } from '@/components/catalog/relations';
import type { Relations } from '@/server/domain/catalog';
import {
  type Entity,
  entityLabels,
  entityPaths,
  type ObjectType,
  organizationLabels,
} from '@/server/domain/catalog-schema';
import { PageHeader } from '../ui/page-header';
import ui from '../ui/ui.module.css';
import styles from './accounts.module.css';
import {
  clusterManagementLabels,
  dataResourceKindLabels,
  repositoryKindLabels,
  serviceKindLabels,
  serviceLinkFields,
  serviceWebExposureLabels,
  showsExternalKeys,
} from './labels';

const EditEntityDetails = dynamic(() =>
  import('./account-editor').then((module) => module.EditEntityDetails),
);
const EditEntityRelations = dynamic(() =>
  import('./account-editor').then((module) => module.EditEntityRelations),
);
type EditorScope = 'details' | 'relations';

const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Moscow',
});
const date = (value: string) => dateFormatter.format(new Date(value));

const editLabels = {
  CloudAccount: 'Редактировать облачный аккаунт',
  Team: 'Редактировать команду',
  Organization: 'Редактировать организацию',
  Product: 'Редактировать продукт',
  Service: 'Редактировать сервис',
  Host: 'Редактировать сервер',
  Repository: 'Редактировать репозиторий',
  KubernetesCluster: 'Редактировать кластер',
  DataResource: 'Редактировать ресурс данных',
  ExternalDependency: 'Редактировать внешнюю зависимость',
} satisfies Record<ObjectType, string>;
const serviceOverviewRoles = [
  'part_of',
  'runs_on',
  'uses',
  'source_in',
  'depends_on',
  'integrates_with',
];

export function AccountDetails({
  account,
  type,
  relations,
  description,
  history,
  diagram,
  impact,
}: {
  account: Entity;
  type: ObjectType;
  relations?: Relations;
  description: ReactNode;
  history: ReactNode;
  diagram?: ReactNode;
  impact?: ReactNode;
}) {
  const organization = relations?.outgoing.find(
    (row) => row.target_type === 'Organization',
  );
  const placement = relations?.outgoing.find(
    (row) =>
      row.relation_type === 'hosted_in' || row.relation_type === 'runs_on',
  );
  const hostedObjects =
    relations?.incoming.filter((row) => row.relation_type === 'hosted_in') ??
    [];
  const overviewOutgoing =
    type === 'Service' && relations
      ? serviceOverviewRoles.flatMap((role) =>
          relations.outgoing.filter((row) => row.relation_type === role),
        )
      : [];
  const overviewIncomingRole =
    type === 'Product'
      ? 'part_of'
      : type === 'Service'
        ? 'depends_on'
        : 'runs_on';
  const overviewIncoming =
    relations?.incoming.filter(
      (row) => row.relation_type === overviewIncomingRole,
    ) ?? [];
  const hostCount = hostedObjects.filter(
    (row) => row.source_type === 'Host',
  ).length;
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const hasDiagram = type === 'Product' || type === 'Service';
  const hasImpact = type === 'Service';
  const activeTab =
    (hasDiagram && requestedTab === 'diagram') ||
    (hasImpact && requestedTab === 'impact') ||
    requestedTab === 'relations' ||
    requestedTab === 'history'
      ? requestedTab
      : 'overview';
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [editor, setEditor] = useState<EditorScope | null>(null);
  const detailsButton = useRef<HTMLButtonElement>(null);
  const relationsButton = useRef<HTMLButtonElement>(null);
  function closeEditor() {
    setEditor(null);
    const trigger = editor === 'relations' ? relationsButton : detailsButton;
    requestAnimationFrame(() =>
      trigger.current?.focus({ preventScroll: true }),
    );
  }
  function refreshEditor(slug: string) {
    startRefresh(() => {
      if (slug === account.slug) {
        router.refresh();
      } else {
        const url = new URL(window.location.href);
        url.pathname = `${entityPaths[type]}/${slug}`;
        router.replace(url.pathname + url.search + url.hash, { scroll: false });
      }
    });
  }
  function editButton(section: EditorScope) {
    const label =
      section === 'details' ? editLabels[type] : 'Редактировать связи';
    return (
      <ActionIcon
        ref={section === 'details' ? detailsButton : relationsButton}
        variant="light"
        aria-label={label}
        aria-haspopup="dialog"
        aria-disabled={refreshing || undefined}
        title={label}
        ml="auto"
        onClick={() => {
          if (!refreshing) setEditor(section);
        }}
      >
        <PencilSimpleIcon size={20} aria-hidden="true" />
      </ActionIcon>
    );
  }
  const relationCount =
    (relations?.incoming.length ?? 0) + (relations?.outgoing.length ?? 0);
  const status =
    type !== 'Team' && type !== 'Organization' ? (
      <Stack gap={4}>
        <ListStatus
          lifecycle={account.lifecycle}
          criticality={account.criticality}
          archived={!!account.archived_at}
        />
        {type !== 'Repository' && !account.criticality && (
          <Text size="sm" c="dimmed">
            Критичность не указана
          </Text>
        )}
      </Stack>
    ) : (
      account.archived_at && <Badge color="gray">В архиве</Badge>
    );
  const productOverview = type === 'Product';
  const links = (
    <section className={productOverview ? undefined : ui.card}>
      <Stack gap="md">
        <Title
          order={productOverview ? 3 : 2}
          className={presentation.sectionTitle}
        >
          <LinkSimpleIcon size={20} aria-hidden="true" />
          Ссылки
          {account.links.length > 0 && (
            <Badge color="gray">{account.links.length}</Badge>
          )}
        </Title>
        {account.links.length ? (
          <ul className={presentation.linkList}>
            {account.links.map((link, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: ссылки не имеют ID, список только для чтения
              <li key={index}>
                <Anchor
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={presentation.linkRow}
                >
                  <LinkSimpleIcon size={18} aria-hidden="true" />
                  <span className={presentation.rowText}>
                    <span className={presentation.rowName}>{link.title}</span>
                    <span className={presentation.rowMeta}>{link.url}</span>
                  </span>
                  <ArrowUpRightIcon size={18} aria-hidden="true" />
                </Anchor>
              </li>
            ))}
          </ul>
        ) : (
          <Text c="dimmed">Ссылки не указаны</Text>
        )}
      </Stack>
    </section>
  );
  const summary = (
    <>
      {status && <div className={styles.detailStatus}>{status}</div>}
      {account.needs_attention && (
        <Stack gap={4} mb="md" className={styles.attention}>
          <div>
            <AttentionBadge />
          </div>
          {account.attention_note && (
            <Text size="sm" className={styles.attentionNote}>
              {account.attention_note}
            </Text>
          )}
        </Stack>
      )}
      <dl className={styles.details}>
        {'provider' in account && (
          <div>
            <dt>ID облака / аккаунта или логин</dt>
            <dd>
              <code>{account.account_identifier || 'Не указан'}</code>
            </dd>
          </div>
        )}
        {organizationLabels[type] && (
          <div>
            <dt>{organizationLabels[type]}</dt>
            <dd>
              <OrganizationLink
                organization={
                  organization
                    ? {
                        name: organization.target_name,
                        slug: organization.target_slug,
                        archived_at: organization.target_archived_at,
                      }
                    : null
                }
              />
            </dd>
          </div>
        )}
        {'url' in account && (
          <>
            <div>
              <dt>URL репозитория</dt>
              <dd>
                <Anchor
                  href={account.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.name}
                >
                  {account.url}
                </Anchor>
              </dd>
            </div>
            <div>
              <dt>Вид репозитория</dt>
              <dd>
                {account.kind
                  ? repositoryKindLabels[account.kind]
                  : 'Не указан'}
              </dd>
            </div>
            <div>
              <dt>Основная ветка</dt>
              <dd>{account.default_branch || 'Не указана'}</dd>
            </div>
          </>
        )}
        {'contact' in account && (
          <div>
            <dt>Контакт</dt>
            <dd>{account.contact || 'Не указан'}</dd>
          </div>
        )}
        {'hostname' in account && (
          <>
            <div>
              <dt>Вид сервера</dt>
              <dd>
                {account.kind === 'vm'
                  ? 'Виртуальная машина'
                  : account.kind === 'bare-metal'
                    ? 'Физический сервер'
                    : 'Не указан'}
              </dd>
            </div>
            <div>
              <dt>Hostname</dt>
              <dd>
                <code>{account.hostname || 'Не указан'}</code>
              </dd>
            </div>
            <div>
              <dt>IP-адреса</dt>
              <dd>
                {account.ip_addresses.length ? (
                  <div className={presentation.chips}>
                    {account.ip_addresses.map((ip) => (
                      <code key={ip}>{ip}</code>
                    ))}
                  </div>
                ) : (
                  'Не указаны'
                )}
              </dd>
            </div>
          </>
        )}
        {'host_id' in account && (
          <div>
            <dt>Движок</dt>
            <dd>{dataResourceKindLabels[account.kind]}</dd>
          </div>
        )}
        {'management' in account && (
          <div>
            <dt>Управление кластером</dt>
            <dd>
              {account.management
                ? clusterManagementLabels[account.management]
                : 'Не указано'}
            </dd>
          </div>
        )}
        {'product_id' in account && (
          <>
            <div>
              <dt>Вид сервиса</dt>
              <dd>
                {account.kind ? serviceKindLabels[account.kind] : 'Не указан'}
              </dd>
            </div>
            <div>
              <dt>Веб-доступ</dt>
              <dd>
                {account.web_exposure
                  ? serviceWebExposureLabels[account.web_exposure]
                  : 'Не указан'}
              </dd>
            </div>
            {serviceLinkFields.map(([field, label, action]) => {
              const url = account[field];
              return (
                url && (
                  <div key={field}>
                    <dt>{label}</dt>
                    <dd>
                      <Anchor
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {action}
                      </Anchor>
                    </dd>
                  </div>
                )
              );
            })}
          </>
        )}
        {'stack' in account && (
          <div>
            <dt>Стек</dt>
            <dd>
              {account.stack.length ? (
                <div className={presentation.chips}>
                  {account.stack.map((item) => (
                    <span key={item.name} className={presentation.stackChip}>
                      {item.name} <code>{item.version}</code>
                    </span>
                  ))}
                </div>
              ) : (
                'Не указан'
              )}
            </dd>
          </div>
        )}
        {'cloud_scope' in account && (
          <div>
            <dt>Папка / проект / сеть</dt>
            <dd>{account.cloud_scope || 'Не указана'}</dd>
          </div>
        )}
        <div>
          <dt>Slug</dt>
          <dd>
            <code>{account.slug}</code>
          </dd>
        </div>
      </dl>
    </>
  );
  const information = (
    <section className={ui.card}>
      <Group justify="space-between" align="flex-start" mb="lg" gap="md">
        <Group gap="sm" wrap="nowrap">
          <span className={presentation.objectIcon}>
            <ObjectIcon type={type} size={24} />
          </span>
          <div>
            <Text size="sm" c="dimmed">
              {entityLabels[type]}
              {'provider' in account ? ` · ${account.provider}` : ''}
            </Text>
            <Title order={2} className={presentation.sectionTitle}>
              Основные сведения
            </Title>
          </div>
        </Group>
        {editButton('details')}
      </Group>
      {productOverview ? (
        <div className={styles.productSummary}>
          <div>{summary}</div>
          {links}
        </div>
      ) : (
        summary
      )}
      {relations && (
        <div className={presentation.context}>
          <Group justify="space-between" gap="sm" mb="sm">
            <Title order={3} className={presentation.sectionTitle}>
              <GraphIcon size={20} aria-hidden="true" />
              Контекст и связи
            </Title>
            <Anchor
              component={Link}
              href={`${entityPaths[type]}/${account.slug}?tab=relations`}
              className={presentation.contextLink}
            >
              Все связи · {relationCount}
              <ArrowUpRightIcon size={16} aria-hidden="true" />
            </Anchor>
          </Group>
          {type === 'Team' ||
          type === 'Organization' ||
          type === 'Repository' ? (
            <Text size="sm" c="dimmed">
              Явные связи с объектами: {relationCount}.
            </Text>
          ) : type === 'Product' || type === 'Service' ? (
            <Stack gap="md">
              <ListResponsibility value={relations.responsibility} />
              {type === 'Service' && (
                <>
                  {overviewOutgoing.length > 0 ? (
                    <RelationGroups rows={overviewOutgoing} headingOrder={4} />
                  ) : (
                    <Text size="sm" c="dimmed">
                      Связи сервиса не указаны
                    </Text>
                  )}
                  {!('product_id' in account && account.product_id) && (
                    <Text size="sm" c="dimmed">
                      Продукт не указан
                    </Text>
                  )}
                </>
              )}
              {overviewIncoming.length > 0 ? (
                <RelationGroups
                  rows={overviewIncoming}
                  incoming
                  headingOrder={4}
                />
              ) : (
                type === 'Product' && (
                  <div>
                    <Title order={4} size="h5" mb={4}>
                      Сервисы продукта
                    </Title>
                    <Text size="sm" c="dimmed">
                      Сервисы не добавлены
                    </Text>
                  </div>
                )
              )}
            </Stack>
          ) : type === 'ExternalDependency' ? (
            <ListResponsibility value={relations.responsibility} />
          ) : (
            <div className={presentation.contextGrid}>
              <div>
                <Text size="sm" c="dimmed" mb={4}>
                  {type === 'CloudAccount'
                    ? 'Размещение'
                    : type === 'DataResource'
                      ? 'Место размещения'
                      : 'Облачный аккаунт'}
                </Text>
                {type === 'CloudAccount' ? (
                  <>
                    <Text size="sm">Серверов в аккаунте: {hostCount}</Text>
                    {hostedObjects.length > hostCount && (
                      <Text size="sm">
                        Других объектов в аккаунте:{' '}
                        {hostedObjects.length - hostCount}
                      </Text>
                    )}
                  </>
                ) : placement ? (
                  <Anchor
                    component={Link}
                    href={`${entityPaths[placement.target_type]}/${placement.target_slug}`}
                    className={presentation.contextLink}
                  >
                    <ObjectIcon type={placement.target_type} size={18} />
                    <span>
                      {placement.target_name}
                      {placement.target_archived_at ? ' (в архиве)' : ''}
                    </span>
                  </Anchor>
                ) : (
                  <Text size="sm">
                    {type === 'DataResource' ? 'Не указано' : 'Не указан'}
                  </Text>
                )}
              </div>
              <ListResponsibility value={relations.responsibility} />
            </div>
          )}
          {(type === 'Host' || type === 'KubernetesCluster') && (
            <Stack gap="md" mt="md">
              {!overviewIncoming.some(
                (row) => row.source_type === 'Service',
              ) && (
                <div>
                  <Title order={4} size="h5" mb={4}>
                    Размещённые сервисы
                  </Title>
                  <Text size="sm" c="dimmed">
                    Сервисы не указаны
                  </Text>
                </div>
              )}
              <RelationGroups
                rows={overviewIncoming}
                incoming
                headingOrder={4}
              />
            </Stack>
          )}
        </div>
      )}
    </section>
  );
  const descriptionSection = description && (
    <section className={ui.card}>
      <Title order={2} mb="md" className={presentation.sectionTitle}>
        <FileTextIcon size={20} aria-hidden="true" />
        Описание
      </Title>
      {description}
    </section>
  );
  const metadata = (
    <section className={ui.card}>
      <Title order={2} mb="md" className={presentation.sectionTitle}>
        <InfoIcon size={20} aria-hidden="true" />
        Служебные сведения
      </Title>
      <dl className={styles.details}>
        <div>
          <dt>UUID</dt>
          <dd>
            <code>{account.id}</code>
          </dd>
        </div>
        <div>
          <dt>Версия</dt>
          <dd>
            <Badge color="gray">Версия {account.revision}</Badge>
          </dd>
        </div>
        <div>
          <dt>Создано (МСК)</dt>
          <dd>{date(account.created_at)}</dd>
        </div>
        <div>
          <dt>Обновлено (МСК)</dt>
          <dd>{date(account.updated_at)}</dd>
        </div>
        <div>
          <dt>Архив (МСК)</dt>
          <dd>
            {account.archived_at ? date(account.archived_at) : 'Не в архиве'}
          </dd>
        </div>
      </dl>
    </section>
  );
  const historySection = (
    <section className={ui.card}>
      <Title order={2} mb="md" className={presentation.sectionTitle}>
        <ClockCounterClockwiseIcon size={20} aria-hidden="true" />
        История объекта
      </Title>
      {history}
    </section>
  );
  return (
    <>
      <PageHeader title={account.name} preserveCase />
      <Tabs
        className={presentation.detail}
        value={activeTab}
        keepMounted={false}
        onChange={(value) => {
          const url = new URL(window.location.href);
          if (value === 'overview') url.searchParams.delete('tab');
          else if (value) url.searchParams.set('tab', value);
          router.push(url.pathname + url.search + url.hash, { scroll: false });
        }}
      >
        <Tabs.List mb="lg" aria-label="Разделы объекта">
          <Tabs.Tab
            value="overview"
            leftSection={<InfoIcon size={18} aria-hidden="true" />}
          >
            Обзор
          </Tabs.Tab>
          <Tabs.Tab
            value="relations"
            leftSection={<GraphIcon size={18} aria-hidden="true" />}
          >
            Связи · {relationCount}
          </Tabs.Tab>
          {hasDiagram && (
            <Tabs.Tab
              value="diagram"
              leftSection={<GraphIcon size={18} aria-hidden="true" />}
            >
              Схема
            </Tabs.Tab>
          )}
          {hasImpact && (
            <Tabs.Tab
              value="impact"
              leftSection={<WarningIcon size={18} aria-hidden="true" />}
            >
              Влияние
            </Tabs.Tab>
          )}
          <Tabs.Tab
            value="history"
            leftSection={
              <ClockCounterClockwiseIcon size={18} aria-hidden="true" />
            }
          >
            История
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="overview">
          <div className={styles.detailLayout}>
            <div className={ui.surfaceStack}>
              {information}
              {descriptionSection}
              {!productOverview && links}
              {showsExternalKeys(type) && account.external_keys.length > 0 && (
                <section className={ui.card}>
                  <Title
                    order={2}
                    mb="md"
                    className={presentation.sectionTitle}
                  >
                    <KeyIcon size={20} aria-hidden="true" />
                    Внешние ключи
                  </Title>
                  <ul className={presentation.linkList}>
                    {account.external_keys.map(({ key, url }) => (
                      <li
                        key={key}
                        className={url ? undefined : styles.externalKey}
                      >
                        {url ? (
                          <Anchor
                            href={url}
                            className={presentation.linkRow}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <span className={presentation.rowText}>
                              <span>
                                <code>{key}</code>
                              </span>
                            </span>
                            <ArrowUpRightIcon size={18} aria-hidden="true" />
                          </Anchor>
                        ) : (
                          <code>{key}</code>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
            <aside
              className={`${ui.surfaceStack} ${styles.detailSidebar}`}
              aria-label="Служебные сведения"
            >
              {metadata}
            </aside>
          </div>
        </Tabs.Panel>
        <Tabs.Panel value="relations">
          <div className={ui.surfaceStack}>
            {relations && (
              <RelationsList
                data={relations}
                incomingOnly={type === 'Organization'}
                grouped
                responsibility={
                  'owner_team_id' in account
                    ? relations.responsibility
                    : undefined
                }
                outgoingAction={
                  ('owner_team_id' in account || organizationLabels[type]) &&
                  editButton('relations')
                }
              />
            )}
          </div>
        </Tabs.Panel>
        {hasDiagram && <Tabs.Panel value="diagram">{diagram}</Tabs.Panel>}
        {hasImpact && <Tabs.Panel value="impact">{impact}</Tabs.Panel>}
        <Tabs.Panel value="history">{historySection}</Tabs.Panel>
      </Tabs>
      {editor === 'details' && (
        <EditEntityDetails
          initial={account}
          type={type}
          onClose={closeEditor}
          onUpdate={refreshEditor}
        />
      )}
      {editor === 'relations' && (
        <EditEntityRelations
          initial={account}
          type={type}
          onClose={closeEditor}
          onUpdate={refreshEditor}
        />
      )}
    </>
  );
}
