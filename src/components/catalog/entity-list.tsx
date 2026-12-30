'use client';
import {
  Badge,
  Button,
  CloseButton,
  Group,
  Highlight,
  Pagination,
  Select,
  type SelectProps,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { useDebouncedCallback } from '@mantine/hooks';
import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CaretUpIcon } from '@phosphor-icons/react/dist/ssr/CaretUp';
import { StackIcon } from '@phosphor-icons/react/dist/ssr/Stack';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Suspense,
  use,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import {
  archiveOptions,
  clusterManagementLabels,
  criticalityLabels,
  dataResourceKindLabels,
  lifecycleLabels,
  options,
  repositoryKindLabels,
  serviceKindLabels,
} from '@/components/hostings/labels';
import { LoadError } from '@/components/hostings/load-error';
import { ContentState } from '@/components/ui/content-state';
import type { ListSummary, RelationOptions } from '@/server/domain/catalog';
import {
  type Entity,
  entityPaths,
  type ObjectType,
  organizationLabels,
} from '@/server/domain/catalog-schema';
import styles from './catalog.module.css';
import {
  AttentionBadge,
  environmentLabel,
  ListRelations,
  ListResponsibility,
  ListStatus,
  OrganizationLink,
} from './list-context';
import { ObjectIcon } from './object-icon';

type FilterChoices = Promise<{ options: RelationOptions; error?: string }>;

export type CatalogListResult =
  | {
      data: { items: Entity[]; total: number; page: number; page_size: number };
      summaries: Record<string, ListSummary>;
      placements: RelationOptions;
    }
  | { error: string; canReset: boolean };

function isFilterSet(key: string, value: string) {
  return (
    Boolean(value) &&
    key !== 'page' &&
    key !== 'page_size' &&
    !(key === 'archive' && value === 'active')
  );
}

export function EntityList({
  type,
  results,
  choices,
  pageSize,
  query,
}: {
  type: Exclude<ObjectType, 'Hosting'>;
  results: Promise<CatalogListResult>;
  choices: FilterChoices;
  pageSize: number;
  query: Record<string, string | string[] | undefined>;
}) {
  const router = useRouter();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const active = Object.fromEntries(
    Object.entries(query).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
  const [filters, setFilters] = useState(active);
  const [pending, startTransition] = useTransition();
  const requestedQuery = useRef('');
  const searchRef = useRef<HTMLInputElement>(null);
  function apply(values: Record<string, string>, page = 1, replace = true) {
    const target = url(values, page);
    requestedQuery.current = target.split('?')[1];
    startTransition(() => {
      if (replace) router.replace(target, { scroll: false });
      else router.push(target, { scroll: false });
    });
  }
  const search = useDebouncedCallback(apply, 350);
  const change = (key: string, value: string | null) => {
    const next = { ...filters, [key]: value ?? '' };
    setFilters(next);
    search.cancel();
    if (key === 'q' && value) search(next);
    else apply(next);
  };
  function url(values: Record<string, string>, page = 1) {
    const params = new URLSearchParams(
      Object.entries(values).filter(([key, value]) => value && key !== 'page'),
    );
    params.set('page', String(page));
    params.set('page_size', String(pageSize));
    return `${entityPaths[type]}?${params}`;
  }
  const paginationDisabled = pending || (filters.q ?? '') !== (active.q ?? '');
  const filtered = Object.entries(active).some(([key, value]) =>
    isFilterSet(key, value),
  );
  const advancedCount = [
    'archive',
    'attention',
    ...(type === 'Host' ? ['kind'] : []),
    ...(type === 'DataResource' || type === 'KubernetesCluster'
      ? ['hosting_id']
      : []),
    'lifecycle',
    'criticality',
    'owner_team_id',
    'environment',
    'product_id',
    'customer_organization_id',
  ].filter((key) => isFilterSet(key, filters[key])).length;
  const canReset =
    filtered ||
    Object.entries(filters).some(([key, value]) => isFilterSet(key, value));
  const queryString = new URLSearchParams(active).toString();
  useLayoutEffect(() => {
    // Ответ своего запроса не должен затирать текст, набранный во время загрузки.
    if (queryString === requestedQuery.current) return;
    search.cancel();
    requestedQuery.current = queryString;
    setFilters(Object.fromEntries(new URLSearchParams(queryString)));
  }, [queryString, search]);
  const hostingFilter = (
    <RelationFilter
      choices={choices}
      target="Hosting"
      label="Площадка"
      placeholder="Все площадки"
      clearButtonProps={{ 'aria-label': 'Очистить площадку' }}
      value={filters.hosting_id || null}
      onChange={(value) => change('hosting_id', value)}
    />
  );
  const mainFilter = {
    Team: null,
    Environment: null,
    Organization: null,
    Product: null,
    Service: { label: 'Вид сервиса', field: 'kind', labels: serviceKindLabels },
    Host: null,
    ExternalSystem: null,
    Repository: {
      label: 'Вид репозитория',
      field: 'kind',
      labels: repositoryKindLabels,
    },
    DataResource: {
      label: 'Движок',
      field: 'kind',
      labels: dataResourceKindLabels,
    },
    KubernetesCluster: {
      label: 'Управление кластером',
      field: 'management',
      labels: clusterManagementLabels,
    },
  }[type];
  const parentFilter =
    type === 'Service'
      ? { type: 'Product', key: 'product_id', label: 'Продукт' }
      : type === 'Product'
        ? {
            type: 'Organization',
            key: 'customer_organization_id',
            label: 'Организация-заказчик',
          }
        : null;
  const attentionFilter = (
    <Select
      label="Внимание"
      data={[
        { value: 'all', label: 'Все' },
        { value: 'required', label: 'Требует внимания' },
        { value: 'clear', label: 'Без отметки' },
      ]}
      value={filters.attention || 'all'}
      onChange={(value) => change('attention', value === 'all' ? null : value)}
      allowDeselect={false}
    />
  );
  const archiveFilter = (
    <Select
      label="Архив"
      data={archiveOptions}
      value={filters.archive ?? 'active'}
      onChange={(value) => change('archive', value)}
      allowDeselect={false}
    />
  );
  return (
    <Stack gap="lg">
      {type === 'Team' ? (
        <div className={styles.advancedFilters}>
          {attentionFilter}
          {archiveFilter}
        </div>
      ) : (
        <form
          className={styles.filters}
          onSubmit={(event) => {
            event.preventDefault();
            search.cancel();
            apply(filters);
          }}
        >
          <div
            className={`${styles.primaryFilters} ${!mainFilter && type !== 'Host' ? styles.searchOnly : ''}`}
          >
            <TextInput
              ref={searchRef}
              label="Поиск"
              placeholder={
                {
                  Host: 'Название, hostname, IP, стек',
                  Repository: 'Название, URL или внешний ключ',
                  DataResource: 'Название, движок, стек, внешний ключ',
                  KubernetesCluster: 'Название, стек, внешний ключ',
                  ExternalSystem: 'Название, описание или внешний ключ',
                  Environment: 'Название или код',
                  Organization: 'Название или описание',
                  Product: 'Название, заказчик или внешний ключ',
                  Service: 'Название, продукт, стек или внешний ключ',
                }[type]
              }
              value={filters.q ?? ''}
              onChange={(event) => change('q', event.currentTarget.value)}
              maxLength={500}
              rightSectionPointerEvents="all"
              rightSection={
                filters.q ? (
                  <CloseButton
                    aria-label="Очистить поиск"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      change('q', '');
                      searchRef.current?.focus();
                    }}
                  />
                ) : null
              }
            />
            {mainFilter ? (
              <Select
                label={mainFilter.label}
                data={options(mainFilter.labels)}
                clearable
                clearButtonProps={{ 'aria-label': 'Очистить фильтр' }}
                value={filters[mainFilter.field] || null}
                onChange={(value) => change(mainFilter.field, value)}
              />
            ) : type === 'Host' ? (
              hostingFilter
            ) : null}
            <Group className={styles.filterActions} gap="xs">
              <Button
                variant="subtle"
                size="compact-sm"
                className={styles.filterToggle}
                rightSection={
                  advancedOpen ? (
                    <CaretUpIcon size={16} aria-hidden="true" />
                  ) : (
                    <CaretDownIcon size={16} aria-hidden="true" />
                  )
                }
                aria-expanded={advancedOpen}
                aria-controls="catalog-advanced-filters"
                onClick={() => setAdvancedOpen(!advancedOpen)}
              >
                Фильтры
                {advancedCount > 0 && ` · ${advancedCount}`}
              </Button>
              <Button
                variant="subtle"
                color="gray"
                size="compact-sm"
                className={styles.filterReset}
                disabled={!canReset}
                onClick={() => {
                  search.cancel();
                  setFilters({});
                  apply({});
                }}
              >
                Сбросить
              </Button>
            </Group>
          </div>
          <div id="catalog-advanced-filters" hidden={!advancedOpen}>
            <div className={styles.advancedFilters}>
              {attentionFilter}
              {archiveFilter}
              {(type === 'DataResource' || type === 'KubernetesCluster') &&
                hostingFilter}
              {parentFilter && (
                <RelationFilter
                  choices={choices}
                  target={parentFilter.type}
                  label={parentFilter.label}
                  clearButtonProps={{ 'aria-label': 'Очистить фильтр' }}
                  value={filters[parentFilter.key] || null}
                  onChange={(value) => change(parentFilter.key, value)}
                />
              )}
              {type === 'Host' && (
                <Select
                  label="Вид сервера"
                  data={[
                    { value: 'vm', label: 'Виртуальная машина' },
                    { value: 'bare-metal', label: 'Физический сервер' },
                  ]}
                  clearable
                  clearButtonProps={{ 'aria-label': 'Очистить фильтр' }}
                  value={filters.kind || null}
                  onChange={(value) => change('kind', value)}
                />
              )}
              {type === 'Service' && (
                <RelationFilter
                  choices={choices}
                  target="Environment"
                  label="Окружение"
                  placeholder="Все окружения"
                  clearButtonProps={{ 'aria-label': 'Очистить окружение' }}
                  value={filters.environment || null}
                  onChange={(value) => change('environment', value)}
                />
              )}
              {type !== 'Environment' &&
                type !== 'Repository' &&
                type !== 'Organization' && (
                  <>
                    <Select
                      label="Состояние"
                      data={options(lifecycleLabels)}
                      clearable
                      clearButtonProps={{ 'aria-label': 'Очистить фильтр' }}
                      value={filters.lifecycle || null}
                      onChange={(value) => change('lifecycle', value)}
                    />
                    <Select
                      label="Критичность"
                      data={options(criticalityLabels)}
                      clearable
                      clearButtonProps={{ 'aria-label': 'Очистить фильтр' }}
                      value={filters.criticality || null}
                      onChange={(value) => change('criticality', value)}
                    />
                    <RelationFilter
                      choices={choices}
                      target="Team"
                      label="Собственный владелец"
                      clearButtonProps={{ 'aria-label': 'Очистить фильтр' }}
                      value={filters.owner_team_id || null}
                      onChange={(value) => change('owner_team_id', value)}
                    />
                  </>
                )}
            </div>
          </div>
        </form>
      )}
      <Suspense
        fallback={
          <ContentState
            kind="loading"
            title="Загружаем каталог"
            description="Читаем записи"
          />
        }
      >
        <EntityResults
          type={type}
          results={results}
          queryText={active.q}
          filtered={filtered}
          pending={pending}
          paginationDisabled={paginationDisabled}
          onPageChange={(page) => {
            search.cancel();
            apply(active, page, false);
          }}
        />
      </Suspense>
    </Stack>
  );
}

function RelationFilter({
  choices,
  target,
  ...props
}: Omit<SelectProps, 'data'> & { choices: FilterChoices; target: string }) {
  return (
    <Suspense
      fallback={
        <Select
          {...props}
          searchable
          clearable
          disabled
          placeholder="Загружаем варианты…"
        />
      }
    >
      <RelationSelect choices={choices} target={target} {...props} />
    </Suspense>
  );
}

function RelationSelect({
  choices,
  target,
  ...props
}: Omit<SelectProps, 'data'> & { choices: FilterChoices; target: string }) {
  const { options, error } = use(choices);
  return (
    <Select
      {...props}
      searchable
      clearable
      disabled={Boolean(error)}
      placeholder={error ? 'Варианты недоступны' : props.placeholder}
      data={options
        .filter((choice) => choice.object_type === target)
        .map((choice) => ({
          value: target === 'Environment' ? choice.slug : choice.id,
          label:
            (target === 'Environment'
              ? environmentLabel(choice)
              : choice.name) + (choice.archived_at ? ' (в архиве)' : ''),
        }))}
    />
  );
}

function EntityResults({
  type,
  results,
  queryText,
  filtered,
  pending,
  paginationDisabled,
  onPageChange,
}: {
  type: Exclude<ObjectType, 'Hosting'>;
  results: Promise<CatalogListResult>;
  queryText?: string;
  filtered: boolean;
  pending: boolean;
  paginationDisabled: boolean;
  onPageChange: (page: number) => void;
}) {
  const result = use(results);
  if ('error' in result) {
    return (
      <Stack align="center" gap="sm">
        <LoadError message={result.error} />
        {result.canReset && (
          <Button component="a" variant="default" href={entityPaths[type]}>
            Сбросить фильтры
          </Button>
        )}
      </Stack>
    );
  }

  const { data, summaries, placements: placementOptions } = result;
  const highlight = (value: string) => (
    <Highlight
      component="span"
      inherit
      highlight={queryText?.trim() || []}
      highlightStyles={{
        background: 'var(--atlas-accent-soft)',
        color: 'var(--atlas-text)',
        fontWeight: 700,
      }}
    >
      {value}
    </Highlight>
  );
  const environmentNames = new Map(
    placementOptions
      .filter((o) => o.object_type === 'Environment')
      .map((o) => [o.slug, environmentLabel(o)]),
  );
  const placements = new Map(
    placementOptions.map((choice) => [choice.id, choice]),
  );
  const renderPlacement = (item: Entity) => {
    const id =
      'host_id' in item
        ? (item.host_id ?? item.kubernetes_cluster_id ?? item.hosting_id)
        : 'hosting_id' in item
          ? item.hosting_id
          : null;
    const placement = id ? placements.get(id) : undefined;
    return placement ? (
      <div className={styles.metaLine}>
        <ObjectIcon type={placement.object_type} size={16} />
        <Link href={`${entityPaths[placement.object_type]}/${placement.slug}`}>
          {placement.name}
          {placement.archived_at ? ' (в архиве)' : ''}
        </Link>
      </div>
    ) : (
      <Text size="sm">Не указано</Text>
    );
  };
  return (
    <Stack gap="lg">
      <Text size="sm" c="dimmed" role="status" aria-live="polite">
        {pending ? 'Обновляем список…' : `Найдено: ${data.total}`}
      </Text>
      {data.items.length ? (
        <section
          className={styles.tableScroll}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: прокручиваемая таблица доступна с клавиатуры
          tabIndex={0}
          aria-label={
            {
              Host: 'Таблица серверов',
              Team: 'Таблица команд',
              Environment: 'Справочник окружений',
              Organization: 'Таблица организаций',
              Product: 'Таблица продуктов',
              Service: 'Таблица сервисов',
              Repository: 'Таблица репозиториев',
              DataResource: 'Таблица ресурсов данных',
              KubernetesCluster: 'Таблица Kubernetes-кластеров',
              ExternalSystem: 'Таблица внешних систем',
            }[type]
          }
        >
          <Table
            className={`${styles.table} ${type === 'Host' ? styles.hostTable : ''}`}
            verticalSpacing="md"
            horizontalSpacing="md"
            highlightOnHover
            highlightOnHoverColor="var(--atlas-list-hover)"
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Название</Table.Th>
                {type === 'Team' ? (
                  <>
                    <Table.Th>Контакт</Table.Th>
                    <Table.Th>Связи</Table.Th>
                  </>
                ) : type === 'Environment' ? (
                  <Table.Th>Сервисы</Table.Th>
                ) : type === 'Organization' ? (
                  <Table.Th>Связи</Table.Th>
                ) : type === 'Repository' ? (
                  <>
                    <Table.Th>Репозиторий</Table.Th>
                    <Table.Th>Состояние</Table.Th>
                  </>
                ) : (
                  <>
                    {type === 'Host' && <Table.Th>Сервер</Table.Th>}
                    {type === 'DataResource' && <Table.Th>Движок</Table.Th>}
                    {type === 'KubernetesCluster' && (
                      <Table.Th>Управление</Table.Th>
                    )}
                    <Table.Th>
                      {type === 'ExternalSystem' ||
                      type === 'Product' ||
                      type === 'Service'
                        ? 'Связи'
                        : 'Размещение'}
                    </Table.Th>
                    <Table.Th>Состояние</Table.Th>
                  </>
                )}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.items.map((item) => (
                <Table.Tr key={item.id}>
                  <Table.Td>
                    <Link
                      href={`${entityPaths[type]}/${item.slug}${'environment' in item ? '?env=' + item.environment : ''}`}
                    >
                      {highlight(item.name)}
                    </Link>
                    <Text size="sm" c="dimmed">
                      {highlight(item.slug)}
                    </Text>
                    {item.needs_attention && <AttentionBadge mt="xs" />}
                    {'product_id' in item && (
                      <Group gap="xs">
                        {[item, ...item.other_environments].map(
                          ({ environment }) => (
                            <Link
                              key={environment}
                              href={`/services/${item.slug}?env=${environment}`}
                            >
                              {environmentNames.get(environment) ?? environment}
                            </Link>
                          ),
                        )}
                      </Group>
                    )}
                    {'product_id' in item && item.kind && (
                      <Text size="sm" c="dimmed">
                        {serviceKindLabels[item.kind]}
                      </Text>
                    )}
                    {(type === 'Team' ||
                      type === 'ExternalSystem' ||
                      type === 'Organization') &&
                      item.description?.trim() && (
                        <Text
                          size="sm"
                          c="dimmed"
                          lineClamp={2}
                          title={item.description}
                          mt={4}
                        >
                          {highlight(item.description)}
                        </Text>
                      )}
                    {summaries[item.id].organization && (
                      <Text size="sm" c="dimmed" mt={4}>
                        {organizationLabels[type]}:{' '}
                        <OrganizationLink
                          organization={summaries[item.id].organization}
                        />
                      </Text>
                    )}
                    {(type === 'Team' ||
                      type === 'Environment' ||
                      type === 'Organization') &&
                      item.archived_at && (
                        <Badge color="gray" mt="xs">
                          В архиве
                        </Badge>
                      )}
                  </Table.Td>
                  {type === 'Environment' ? (
                    <Table.Td>
                      <Link href={`/services?environment=${item.slug}`}>
                        Сервисы окружения
                      </Link>
                    </Table.Td>
                  ) : type === 'Organization' ? (
                    <Table.Td>
                      <ListRelations
                        archivedAt={item.archived_at}
                        href={`${entityPaths.Organization}/${item.slug}`}
                        count={summaries[item.id].relations}
                      />
                    </Table.Td>
                  ) : 'contact' in item ? (
                    <>
                      <Table.Td>{item.contact || 'Не указан'}</Table.Td>
                      <Table.Td>
                        <ListRelations
                          archivedAt={item.archived_at}
                          href={`/teams/${item.slug}`}
                          count={summaries[item.id].relations}
                        />
                        <Text size="sm" c="dimmed" mt={4}>
                          {!item.archived_at && 'Явные связи с объектами'}
                        </Text>
                      </Table.Td>
                    </>
                  ) : 'url' in item ? (
                    <>
                      <Table.Td>
                        <Text size="sm" className={styles.technical}>
                          {highlight(item.url)}
                        </Text>
                        <Text size="sm" c="dimmed">
                          {[
                            item.kind && repositoryKindLabels[item.kind],
                            item.default_branch,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <ListStatus
                          lifecycle={item.lifecycle}
                          criticality={null}
                          archived={!!item.archived_at}
                        />
                      </Table.Td>
                    </>
                  ) : 'owner_team_id' in item ? (
                    <>
                      {'hostname' in item && (
                        <Table.Td>
                          <Text size="sm" className={styles.technical}>
                            {highlight(item.hostname || 'Hostname не указан')}
                          </Text>
                          <Text
                            size="sm"
                            c="dimmed"
                            className={styles.technical}
                          >
                            {highlight(
                              item.ip_addresses.join(', ') || 'IP не указаны',
                            )}
                          </Text>
                          <Text size="sm">
                            {item.kind === 'vm'
                              ? 'Виртуальная машина'
                              : item.kind === 'bare-metal'
                                ? 'Физический сервер'
                                : 'Вид не указан'}
                          </Text>
                        </Table.Td>
                      )}
                      {'host_id' in item && (
                        <Table.Td>
                          {highlight(dataResourceKindLabels[item.kind])}
                        </Table.Td>
                      )}
                      {'management' in item && (
                        <Table.Td>
                          {item.management
                            ? clusterManagementLabels[item.management]
                            : 'Не указано'}
                        </Table.Td>
                      )}
                      <Table.Td>
                        {'hosting_id' in item && renderPlacement(item)}
                        {(type === 'Product' || type === 'Service') && (
                          <ListResponsibility
                            value={summaries[item.id].responsibility}
                          />
                        )}
                        {'hosting_scope' in item && item.hosting_scope && (
                          <Text
                            size="sm"
                            c="dimmed"
                            lineClamp={2}
                            title={item.hosting_scope}
                            mt={4}
                          >
                            {item.hosting_scope}
                          </Text>
                        )}
                        <div
                          className={
                            'hosting_id' in item
                              ? styles.rowRelations
                              : undefined
                          }
                        >
                          <ListRelations
                            archivedAt={item.archived_at}
                            environment={
                              'environment' in item
                                ? item.environment
                                : undefined
                            }
                            href={`${entityPaths[type]}/${item.slug}`}
                            count={summaries[item.id].relations}
                          />
                        </div>
                      </Table.Td>
                      <Table.Td>
                        <ListStatus
                          lifecycle={item.lifecycle}
                          criticality={item.criticality}
                          archived={!!item.archived_at}
                        />
                        {'stack' in item && item.stack.length > 0 && (
                          <div
                            className={styles.metaLine}
                            style={{ marginTop: 8 }}
                          >
                            <StackIcon size={16} aria-hidden="true" />
                            <Text
                              size="sm"
                              c="dimmed"
                              lineClamp={2}
                              title={item.stack
                                .map((part) => `${part.name} ${part.version}`)
                                .join(', ')}
                            >
                              {highlight(
                                item.stack
                                  .map((part) => `${part.name} ${part.version}`)
                                  .join(' · '),
                              )}
                            </Text>
                          </div>
                        )}
                      </Table.Td>
                    </>
                  ) : null}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </section>
      ) : data.total > 0 ? (
        <Stack align="center">
          <ContentState
            kind="empty"
            title="На этой странице нет записей"
            description="Вернитесь к первой странице списка."
          />
          <Button
            variant="default"
            disabled={paginationDisabled}
            onClick={() => onPageChange(1)}
          >
            К первой странице
          </Button>
        </Stack>
      ) : (
        <ContentState
          kind="empty"
          title={filtered ? 'Ничего не найдено' : 'Нет записей вне архива'}
          description={
            filtered
              ? 'Измените или сбросьте фильтры.'
              : 'Чтобы посмотреть архивные записи, измените фильтр «Архив».'
          }
        />
      )}
      {data.items.length > 0 && data.total > data.page_size && (
        <Group justify="space-between" gap="sm">
          <Text size="sm" c="dimmed">
            {`${(data.page - 1) * data.page_size + 1}–${(data.page - 1) * data.page_size + data.items.length} из ${data.total}`}
          </Text>
          <Pagination
            aria-label="Страницы каталога"
            value={data.page}
            total={Math.ceil(data.total / data.page_size)}
            disabled={paginationDisabled}
            onChange={onPageChange}
          />
        </Group>
      )}
    </Stack>
  );
}
