'use client';
import {
  Badge,
  Button,
  Group,
  Pagination,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CaretUpIcon } from '@phosphor-icons/react/dist/ssr/CaretUp';
import { CloudIcon } from '@phosphor-icons/react/dist/ssr/Cloud';
import { StackIcon } from '@phosphor-icons/react/dist/ssr/Stack';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  criticalityLabels,
  lifecycleLabels,
  options,
} from '@/components/cloud-accounts/labels';
import { ContentState } from '@/components/ui/content-state';
import type { ListSummary, RelationOptions } from '@/server/domain/catalog';
import { type Entity, entityPaths } from '@/server/domain/catalog-schema';
import styles from './catalog.module.css';
import { ListRelations, ListResponsibility, ListStatus } from './list-context';
export function EntityList({
  type,
  data,
  choices,
  summaries,
  query,
}: {
  type: 'Team' | 'Host';
  data: { items: Entity[]; total: number; page: number; page_size: number };
  choices: RelationOptions;
  summaries: Record<string, ListSummary>;
  query: Record<string, string | string[] | undefined>;
}) {
  const router = useRouter();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [filters, setFilters] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(query).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    ),
  );
  const change = (key: string, value: string | null) =>
    setFilters({ ...filters, [key]: value ?? '' });
  function url(values: Record<string, string>, page = 1) {
    const params = new URLSearchParams(
      Object.entries(values).filter(([key, value]) => value && key !== 'page'),
    );
    params.set('page', String(page));
    params.set('page_size', String(data.page_size));
    return `${entityPaths[type]}?${params}`;
  }
  const active = Object.fromEntries(
    Object.entries(query).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
  const filtered = Object.entries(active).some(
    ([key, value]) =>
      !['page', 'page_size'].includes(key) && value && value !== 'all',
  );
  const advancedCount = [
    'archive',
    'kind',
    'lifecycle',
    'criticality',
    'owner_team_id',
    'operator_team_id',
  ].filter((key) => filters[key] && filters[key] !== 'all').length;
  const canReset =
    filtered ||
    Object.entries(filters).some(
      ([key, value]) =>
        !['page', 'page_size'].includes(key) && value && value !== 'all',
    );
  const actions = (
    <>
      <Button type="submit">Применить</Button>
      {canReset && (
        <Button
          variant="subtle"
          onClick={() => {
            setFilters({});
            router.push(url({}));
          }}
        >
          Сбросить
        </Button>
      )}
    </>
  );
  return (
    <Stack gap="lg">
      {type === 'Host' && (
        <form
          className={styles.filters}
          onSubmit={(event) => {
            event.preventDefault();
            router.push(url(filters));
          }}
        >
          <div className={styles.primaryFilters}>
            <TextInput
              label="Поиск"
              placeholder="Название, hostname, IP, стек"
              value={filters.q ?? ''}
              onChange={(event) => change('q', event.currentTarget.value)}
              maxLength={500}
            />
            <Select
              label="Облачный аккаунт"
              placeholder="Все аккаунты"
              searchable
              clearable
              value={filters.cloud_account_id || null}
              onChange={(value) => change('cloud_account_id', value)}
              data={choices
                .filter((choice) => choice.object_type === 'CloudAccount')
                .map((choice) => ({
                  value: choice.id,
                  label:
                    choice.name + (choice.archived_at ? ' (в архиве)' : ''),
                }))}
            />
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
                aria-controls="host-advanced-filters"
                onClick={() => setAdvancedOpen(!advancedOpen)}
              >
                Фильтры
                {advancedCount > 0 && ` · ${advancedCount}`}
              </Button>
              {!advancedOpen && actions}
            </Group>
          </div>
          <div id="host-advanced-filters" hidden={!advancedOpen}>
            <div className={styles.advancedFilters}>
              <Select
                label="Архив"
                data={[
                  { value: 'all', label: 'Все записи' },
                  { value: 'active', label: 'Без архивных' },
                  { value: 'archived', label: 'Только архивные' },
                ]}
                value={filters.archive ?? 'all'}
                onChange={(value) => change('archive', value)}
                allowDeselect={false}
              />
              <Select
                label="Вид сервера"
                data={[
                  { value: 'vm', label: 'Виртуальная машина' },
                  { value: 'bare-metal', label: 'Физический сервер' },
                ]}
                clearable
                value={filters.kind || null}
                onChange={(value) => change('kind', value)}
              />
              <Select
                label="Состояние"
                data={options(lifecycleLabels)}
                clearable
                value={filters.lifecycle || null}
                onChange={(value) => change('lifecycle', value)}
              />
              <Select
                label="Критичность"
                data={options(criticalityLabels)}
                clearable
                value={filters.criticality || null}
                onChange={(value) => change('criticality', value)}
              />
              {(['owner_team_id', 'operator_team_id'] as const).map((key) => (
                <Select
                  key={key}
                  label={
                    key === 'owner_team_id'
                      ? 'Собственный владелец'
                      : 'Собственный эксплуатант'
                  }
                  searchable
                  clearable
                  value={filters[key] || null}
                  onChange={(value) => change(key, value)}
                  data={choices
                    .filter((choice) => choice.object_type === 'Team')
                    .map((choice) => ({
                      value: choice.id,
                      label:
                        choice.name + (choice.archived_at ? ' (в архиве)' : ''),
                    }))}
                />
              ))}
            </div>
            <Group gap="xs" mt="sm">
              {actions}
            </Group>
          </div>
        </form>
      )}
      <Text size="sm" c="dimmed">
        Найдено: {data.total}
      </Text>
      {data.items.length ? (
        <section
          className={styles.tableScroll}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: прокручиваемая таблица доступна с клавиатуры
          tabIndex={0}
          aria-label={type === 'Host' ? 'Таблица серверов' : 'Таблица команд'}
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
                ) : (
                  <>
                    <Table.Th>Сервер</Table.Th>
                    <Table.Th>Размещение</Table.Th>
                    <Table.Th>Ответственные</Table.Th>
                    <Table.Th>Состояние</Table.Th>
                  </>
                )}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.items.map((item) => (
                <Table.Tr key={item.id}>
                  <Table.Td>
                    <Link href={`${entityPaths[type]}/${item.slug}`}>
                      {item.name}
                    </Link>
                    <Text size="sm" c="dimmed">
                      {item.slug}
                    </Text>
                    {item.description && (
                      <Text
                        size="sm"
                        c="dimmed"
                        lineClamp={2}
                        title={item.description}
                        mt={4}
                      >
                        {item.description}
                      </Text>
                    )}
                    {'contact' in item && item.archived_at && (
                      <Badge color="gray" mt="xs">
                        В архиве
                      </Badge>
                    )}
                  </Table.Td>
                  {'contact' in item ? (
                    <>
                      <Table.Td>{item.contact || 'Не указан'}</Table.Td>
                      <Table.Td>
                        <ListRelations
                          href={`/teams/${item.slug}`}
                          count={summaries[item.id].relations}
                        />
                        <Text size="sm" c="dimmed" mt={4}>
                          Явные связи с объектами
                        </Text>
                      </Table.Td>
                    </>
                  ) : 'hostname' in item ? (
                    <>
                      <Table.Td>
                        <Text size="sm" className={styles.technical}>
                          {item.hostname || 'Hostname не указан'}
                        </Text>
                        <Text size="sm" c="dimmed" className={styles.technical}>
                          {item.ip_addresses.join(', ') || 'IP не указаны'}
                        </Text>
                        <Text size="sm">
                          {item.kind === 'vm'
                            ? 'Виртуальная машина'
                            : item.kind === 'bare-metal'
                              ? 'Физический сервер'
                              : 'Вид не указан'}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <div className={styles.metaLine}>
                          <CloudIcon size={16} aria-hidden="true" />
                          {item.cloud_account_id
                            ? (() => {
                                const account = choices.find(
                                  (choice) =>
                                    choice.id === item.cloud_account_id,
                                );
                                return account ? (
                                  <Link
                                    href={`/infrastructure/${account.slug}`}
                                  >
                                    {account.name}
                                    {account.archived_at ? ' (в архиве)' : ''}
                                  </Link>
                                ) : (
                                  'Не указано'
                                );
                              })()
                            : 'Не указано'}
                        </div>
                        {item.cloud_scope && (
                          <Text
                            size="sm"
                            c="dimmed"
                            lineClamp={2}
                            title={item.cloud_scope}
                            mt={4}
                          >
                            {item.cloud_scope}
                          </Text>
                        )}
                        <div className={styles.rowRelations}>
                          <ListRelations
                            href={`/hosts/${item.slug}`}
                            count={summaries[item.id].relations}
                          />
                        </div>
                      </Table.Td>
                      <Table.Td>
                        <ListResponsibility
                          value={summaries[item.id].responsibility}
                        />
                      </Table.Td>
                      <Table.Td>
                        <ListStatus
                          lifecycle={item.lifecycle}
                          criticality={item.criticality}
                          archived={!!item.archived_at}
                        />
                        {item.stack.length > 0 && (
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
                              {item.stack
                                .map((part) => `${part.name} ${part.version}`)
                                .join(' · ')}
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
      ) : (
        <ContentState
          kind="empty"
          title={
            filtered
              ? 'Ничего не найдено'
              : type === 'Team'
                ? 'Команд пока нет'
                : 'Серверов пока нет'
          }
          description={
            filtered
              ? 'Измените или сбросьте фильтры.'
              : 'Создайте первую запись.'
          }
        />
      )}
      {data.total > data.page_size && (
        <Group justify="space-between" gap="sm">
          <Text size="sm" c="dimmed">
            {data.items.length
              ? `${(data.page - 1) * data.page_size + 1}–${(data.page - 1) * data.page_size + data.items.length} из ${data.total}`
              : `0 из ${data.total}`}
          </Text>
          <Pagination
            aria-label="Страницы каталога"
            value={data.page}
            total={Math.ceil(data.total / data.page_size)}
            onChange={(page) => router.push(url(active, page))}
          />
        </Group>
      )}
    </Stack>
  );
}
