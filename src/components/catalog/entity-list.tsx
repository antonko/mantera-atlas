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
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  criticalityLabels,
  lifecycleLabels,
  options,
} from '@/components/cloud-accounts/labels';
import { ContentState } from '@/components/ui/content-state';
import type { RelationOptions } from '@/server/domain/catalog';
import { type Entity, entityPaths } from '@/server/domain/catalog-schema';
import styles from './catalog.module.css';
export function EntityList({
  type,
  data,
  choices,
  query,
}: {
  type: 'Team' | 'Host';
  data: { items: Entity[]; total: number; page: number; page_size: number };
  choices: RelationOptions;
  query: Record<string, string | string[] | undefined>;
}) {
  const router = useRouter();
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
          <TextInput
            label="Поиск"
            placeholder={
              type === 'Host'
                ? 'Название, hostname, IP, стек'
                : 'Название, контакт'
            }
            value={filters.q ?? ''}
            onChange={(event) => change('q', event.currentTarget.value)}
            maxLength={500}
          />
          <TextInput
            label="Тег"
            value={filters.tag ?? ''}
            onChange={(event) => change('tag', event.currentTarget.value)}
          />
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
          {type === 'Host' && (
            <>
              <Select
                label="Вид сервера"
                data={[
                  { value: 'vm', label: 'Виртуальная машина' },
                  { value: 'bare-metal', label: 'Физический сервер' },
                ]}
                clearable
                value={filters.kind ?? null}
                onChange={(value) => change('kind', value)}
              />
              <Select
                label="Состояние"
                data={options(lifecycleLabels)}
                clearable
                value={filters.lifecycle ?? null}
                onChange={(value) => change('lifecycle', value)}
              />
              <Select
                label="Критичность"
                data={options(criticalityLabels)}
                clearable
                value={filters.criticality ?? null}
                onChange={(value) => change('criticality', value)}
              />
              {(
                [
                  'cloud_account_id',
                  'owner_team_id',
                  'operator_team_id',
                ] as const
              ).map((key) => (
                <Select
                  key={key}
                  label={
                    key === 'cloud_account_id'
                      ? 'Облачный аккаунт'
                      : key === 'owner_team_id'
                        ? 'Собственный владелец'
                        : 'Собственный эксплуатант'
                  }
                  searchable
                  clearable
                  value={filters[key] ?? null}
                  onChange={(value) => change(key, value)}
                  data={choices
                    .filter(
                      (choice) =>
                        choice.object_type ===
                        (key === 'cloud_account_id' ? 'CloudAccount' : 'Team'),
                    )
                    .map((choice) => ({
                      value: choice.id,
                      label:
                        choice.name + (choice.archived_at ? ' (в архиве)' : ''),
                    }))}
                />
              ))}
            </>
          )}
          <Group className={styles.filterActions}>
            <Button type="submit" variant="default">
              Применить
            </Button>
            <Button
              variant="subtle"
              onClick={() => {
                setFilters({});
                router.push(url({}));
              }}
            >
              Сбросить
            </Button>
          </Group>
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
            className={styles.table}
            verticalSpacing="md"
            horizontalSpacing="md"
            highlightOnHover
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Название</Table.Th>
                {type === 'Team' ? (
                  <Table.Th>Контакт</Table.Th>
                ) : (
                  <>
                    <Table.Th>Сервер</Table.Th>
                    <Table.Th>Размещение</Table.Th>
                    <Table.Th>Состояние</Table.Th>
                  </>
                )}
                <Table.Th>Теги</Table.Th>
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
                    {item.archived_at && (
                      <Badge color="gray" mt="xs">
                        В архиве
                      </Badge>
                    )}
                  </Table.Td>
                  {'contact' in item ? (
                    <Table.Td>{item.contact || 'Не указан'}</Table.Td>
                  ) : 'hostname' in item ? (
                    <>
                      <Table.Td>
                        <Text size="sm">
                          {item.hostname || 'Hostname не указан'}
                        </Text>
                        <Text size="sm" c="dimmed">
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
                        {item.cloud_account_id
                          ? (() => {
                              const account = choices.find(
                                (choice) => choice.id === item.cloud_account_id,
                              );
                              return account ? (
                                <Link href={`/infrastructure/${account.slug}`}>
                                  {account.name}
                                  {account.archived_at ? ' (в архиве)' : ''}
                                </Link>
                              ) : (
                                'Не указан'
                              );
                            })()
                          : 'Не указано'}
                      </Table.Td>
                      <Table.Td>
                        <Badge
                          color={
                            item.lifecycle === 'planned'
                              ? 'blue'
                              : item.lifecycle === 'deprecated'
                                ? 'yellow'
                                : 'gray'
                          }
                        >
                          {lifecycleLabels[item.lifecycle]}
                        </Badge>
                        <Text size="sm" mt="xs">
                          {item.criticality
                            ? criticalityLabels[item.criticality]
                            : 'Критичность не указана'}
                        </Text>
                      </Table.Td>
                    </>
                  ) : null}
                  <Table.Td>
                    {item.tags.length ? item.tags.join(', ') : 'Не указаны'}
                  </Table.Td>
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
        <Pagination
          aria-label="Страницы каталога"
          value={data.page}
          total={Math.ceil(data.total / data.page_size)}
          onChange={(page) => router.push(url(active, page))}
        />
      )}
    </Stack>
  );
}
