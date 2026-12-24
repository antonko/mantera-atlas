'use client';

import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Modal,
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
import { entityOperation } from '@/app/catalog/actions';
import { EnvironmentPicker } from '@/components/catalog/environment-picker';
import {
  AttentionBadge,
  ListResponsibility,
  ListStatus,
  OrganizationLink,
} from '@/components/catalog/list-context';
import presentation from '@/components/catalog/object.module.css';
import { ObjectIcon } from '@/components/catalog/object-icon';
import { RelationGroups, RelationsList } from '@/components/catalog/relations';
import { PublishChatPage } from '@/components/chat/page-context';
import type { RelationOptions, Relations } from '@/server/domain/catalog';
import {
  type Entity,
  entityLabels,
  entityPaths,
  type ObjectType,
  organizationLabels,
} from '@/server/domain/catalog-schema';
import { PageHeader } from '../ui/page-header';
import ui from '../ui/ui.module.css';
import styles from './hostings.module.css';
import {
  clusterManagementLabels,
  dataResourceKindLabels,
  hostingKindLabels,
  repositoryKindLabels,
  serviceKindLabels,
  serviceLinkFields,
  serviceWebExposureLabels,
  showsExternalKeys,
} from './labels';

const EditEntityDetails = dynamic(() =>
  import('./entity-editor').then((module) => module.EditEntityDetails),
);
const EditEntityRelations = dynamic(() =>
  import('./entity-editor').then((module) => module.EditEntityRelations),
);
type EditorScope = 'details' | 'relations';

const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Moscow',
});
const date = (value: string) => dateFormatter.format(new Date(value));

const editLabels = {
  Hosting: 'Редактировать площадку',
  Team: 'Редактировать команду',
  Environment: 'Редактировать окружение',
  Organization: 'Редактировать организацию',
  Product: 'Редактировать продукт',
  Service: 'Редактировать сервис',
  Host: 'Редактировать сервер',
  Repository: 'Редактировать репозиторий',
  KubernetesCluster: 'Редактировать кластер',
  DataResource: 'Редактировать ресурс данных',
  ExternalSystem: 'Редактировать внешнюю систему',
} satisfies Record<ObjectType, string>;
const serviceOverviewRoles = [
  'part_of',
  'runs_on',
  'uses',
  'source_in',
  'depends_on',
  'integrates_with',
];

export function EntityDetails({
  archiveReason,
  canEdit,
  entity,
  type,
  relations,
  description,
  history,
  diagram,
  impact,
  environment,
  environments,
}: {
  canEdit: boolean;
  entity: Entity;
  archiveReason?: string | null;
  type: ObjectType;
  relations?: Relations;
  description: ReactNode;
  history: ReactNode;
  diagram?: ReactNode;
  impact?: ReactNode;
  environment?: string;
  environments?: RelationOptions;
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
  const hasDiagram =
    !entity.archived_at && (type === 'Product' || type === 'Service');
  const hasImpact = !entity.archived_at && type === 'Service';
  const activeTab =
    (hasDiagram && requestedTab === 'diagram') ||
    (hasImpact && requestedTab === 'impact') ||
    (!entity.archived_at && requestedTab === 'relations') ||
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
      if (slug === entity.slug) {
        router.refresh();
      } else {
        const url = new URL(window.location.href);
        url.pathname = `${entityPaths[type]}/${slug}`;
        router.replace(url.pathname + url.search + url.hash, { scroll: false });
      }
    });
  }
  function editButton(section: EditorScope) {
    if (!canEdit || entity.archived_at) return null;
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
    type !== 'Team' && type !== 'Organization' && type !== 'Environment' ? (
      <Stack gap={4}>
        <ListStatus
          lifecycle={entity.lifecycle}
          criticality={entity.criticality}
          archived={!!entity.archived_at}
        />
        {type !== 'Repository' && !entity.criticality && (
          <Text size="sm" c="dimmed">
            Критичность не указана
          </Text>
        )}
      </Stack>
    ) : (
      entity.archived_at && <Badge color="gray">В архиве</Badge>
    );
  const productOverview = type === 'Product';
  const visibleLinks =
    'environment_links' in entity ? entity.environment_links : entity.links;
  const visibleKeys = entity.external_keys.filter(
    (k) => !k.environment || k.environment === environment,
  );
  const links = (
    <section className={productOverview ? undefined : ui.card}>
      <Stack gap="md">
        <Title
          order={productOverview ? 3 : 2}
          className={presentation.sectionTitle}
        >
          <LinkSimpleIcon size={20} aria-hidden="true" />
          Ссылки
          {visibleLinks.length > 0 && (
            <Badge color="gray">{visibleLinks.length}</Badge>
          )}
        </Title>
        {visibleLinks.length ? (
          <ul className={presentation.linkList}>
            {visibleLinks.map((link, index) => (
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
      {entity.needs_attention && (
        <Stack gap={4} mb="md" className={styles.attention}>
          <div>
            <AttentionBadge />
          </div>
          {entity.attention_note && (
            <Text size="sm" className={styles.attentionNote}>
              {entity.attention_note}
            </Text>
          )}
        </Stack>
      )}
      <dl className={styles.details}>
        {'provider' in entity && (
          <div>
            <dt>Тип площадки</dt>
            <dd>
              {entity.hosting_kind
                ? hostingKindLabels[entity.hosting_kind]
                : 'Не указан'}
            </dd>
            <dt>Идентификатор площадки</dt>
            <dd>
              <code>{entity.hosting_identifier || 'Не указан'}</code>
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
        {'url' in entity && (
          <>
            <div>
              <dt>URL репозитория</dt>
              <dd>
                <Anchor
                  href={entity.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.name}
                >
                  {entity.url}
                </Anchor>
              </dd>
            </div>
            <div>
              <dt>Вид репозитория</dt>
              <dd>
                {entity.kind ? repositoryKindLabels[entity.kind] : 'Не указан'}
              </dd>
            </div>
            <div>
              <dt>Основная ветка</dt>
              <dd>{entity.default_branch || 'Не указана'}</dd>
            </div>
          </>
        )}
        {'contact' in entity && (
          <div>
            <dt>Контакт</dt>
            <dd>{entity.contact || 'Не указан'}</dd>
          </div>
        )}
        {'hostname' in entity && (
          <>
            <div>
              <dt>Вид сервера</dt>
              <dd>
                {entity.kind === 'vm'
                  ? 'Виртуальная машина'
                  : entity.kind === 'bare-metal'
                    ? 'Физический сервер'
                    : 'Не указан'}
              </dd>
            </div>
            <div>
              <dt>Hostname</dt>
              <dd>
                <code>{entity.hostname || 'Не указан'}</code>
              </dd>
            </div>
            <div>
              <dt>IP-адреса</dt>
              <dd>
                {entity.ip_addresses.length ? (
                  <div className={presentation.chips}>
                    {entity.ip_addresses.map((ip) => (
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
        {'host_id' in entity && (
          <div>
            <dt>Движок</dt>
            <dd>{dataResourceKindLabels[entity.kind]}</dd>
          </div>
        )}
        {'management' in entity && (
          <div>
            <dt>Управление кластером</dt>
            <dd>
              {entity.management
                ? clusterManagementLabels[entity.management]
                : 'Не указано'}
            </dd>
          </div>
        )}
        {'product_id' in entity && (
          <>
            <div>
              <dt>Вид сервиса</dt>
              <dd>
                {entity.kind ? serviceKindLabels[entity.kind] : 'Не указан'}
              </dd>
            </div>
            <div>
              <dt>Веб-доступ</dt>
              <dd>
                {entity.web_exposure
                  ? serviceWebExposureLabels[entity.web_exposure]
                  : 'Не указан'}
              </dd>
            </div>
            {serviceLinkFields.map(([field, label, action]) => {
              const url = entity[field];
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
        {'stack' in entity && (
          <div>
            <dt>Стек</dt>
            <dd>
              {entity.stack.length ? (
                <div className={presentation.chips}>
                  {entity.stack.map((item) => (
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
        {'hosting_scope' in entity && (
          <div>
            <dt>Папка / проект / сеть</dt>
            <dd>{entity.hosting_scope || 'Не указана'}</dd>
          </div>
        )}
        <div>
          <dt>Slug</dt>
          <dd>
            <code>{entity.slug}</code>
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
              {'provider' in entity ? ` · ${entity.provider}` : ''}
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
      {type === 'Environment' && (
        <Anchor component={Link} href={`/services?environment=${entity.slug}`}>
          Сервисы окружения
        </Anchor>
      )}
      {relations && type !== 'Environment' && (
        <div className={presentation.context}>
          <Group justify="space-between" gap="sm" mb="sm">
            <Title order={3} className={presentation.sectionTitle}>
              <GraphIcon size={20} aria-hidden="true" />
              Контекст и связи
            </Title>
            <Anchor
              component={Link}
              href={`${entityPaths[type]}/${entity.slug}?tab=relations${type === 'Service' ? '&env=' + environment : ''}`}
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
                  {!('product_id' in entity && entity.product_id) && (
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
          ) : type === 'ExternalSystem' ? (
            <ListResponsibility value={relations.responsibility} />
          ) : (
            <div className={presentation.contextGrid}>
              <div>
                <Text size="sm" c="dimmed" mb={4}>
                  {type === 'Hosting'
                    ? 'Размещение'
                    : type === 'DataResource'
                      ? 'Место размещения'
                      : 'Площадка'}
                </Text>
                {type === 'Hosting' ? (
                  <>
                    <Text size="sm">Серверов на площадке: {hostCount}</Text>
                    {hostedObjects.length > hostCount && (
                      <Text size="sm">
                        Других объектов на площадке:{' '}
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
            <code>{entity.id}</code>
          </dd>
        </div>
        <div>
          <dt>Версия</dt>
          <dd>
            <Badge color="gray">Версия {entity.revision}</Badge>
          </dd>
        </div>
        <div>
          <dt>Создано (МСК)</dt>
          <dd>{date(entity.created_at)}</dd>
        </div>
        <div>
          <dt>Обновлено (МСК)</dt>
          <dd>{date(entity.updated_at)}</dd>
        </div>
        <div>
          <dt>Архив (МСК)</dt>
          <dd>
            {entity.archived_at ? date(entity.archived_at) : 'Не в архиве'}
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
      <PublishChatPage
        href={`${entityPaths[type]}/${entity.slug}`}
        name={entity.name}
        type={type}
        id={entity.id}
        tab={activeTab}
        environment={
          type === 'Service' || type === 'Product' ? environment : undefined
        }
      />
      <PageHeader title={entity.name} preserveCase>
        {canEdit && entity.archived_at && (
          <RestoreEntity entity={entity} type={type} />
        )}
      </PageHeader>
      {!entity.archived_at &&
        environments &&
        environment &&
        (type === 'Service' ||
          (type === 'Product' && activeTab === 'diagram')) && (
          <EnvironmentPicker
            options={environments}
            value={environment}
            service={'product_id' in entity ? entity : undefined}
            canEdit={canEdit}
          />
        )}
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
          {!entity.archived_at && (
            <Tabs.Tab
              value="relations"
              leftSection={<GraphIcon size={18} aria-hidden="true" />}
            >
              Связи · {relationCount}
            </Tabs.Tab>
          )}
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
              {!productOverview && type !== 'Environment' && links}
              {showsExternalKeys(type) && visibleKeys.length > 0 && (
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
                    {visibleKeys.map(({ key, url }) => (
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
                incomingOnly={type === 'Organization' || type === 'Environment'}
                grouped
                responsibility={
                  'owner_team_id' in entity
                    ? relations.responsibility
                    : undefined
                }
                outgoingAction={
                  ('owner_team_id' in entity || organizationLabels[type]) &&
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
      {canEdit && editor === 'details' && (
        <EditEntityDetails
          archiveReason={archiveReason}
          initial={entity}
          type={type}
          onClose={closeEditor}
          onUpdate={refreshEditor}
        />
      )}
      {canEdit && editor === 'relations' && (
        <EditEntityRelations
          initial={entity}
          type={type}
          onClose={closeEditor}
          onUpdate={refreshEditor}
        />
      )}
    </>
  );
}

function RestoreEntity({ type, entity }: { type: ObjectType; entity: Entity }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function restore() {
    setBusy(true);
    try {
      const result = await entityOperation(type, entity.id, 'restore', {
        expected_revision: entity.revision,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setError(
        'Не удалось восстановить объект. Обновите страницу и повторите попытку.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
          setError('');
        }}
      >
        Вернуть из архива
      </Button>
      <Modal
        opened={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title="Вернуть объект из архива?"
        closeButtonProps={{ 'aria-label': 'Закрыть подтверждение' }}
      >
        <Stack>
          <Text>«{entity.name}» вернётся в каталог без прежних связей.</Text>
          {error && <Alert color="red">{error}</Alert>}
          <Group justify="end">
            <Button
              variant="default"
              data-autofocus
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Отмена
            </Button>
            <Button loading={busy} onClick={restore}>
              Восстановить
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
