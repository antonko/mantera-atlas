'use client';
import { Button, Select, Stack, TextInput } from '@mantine/core';
import { useState } from 'react';
import { loadChanges } from '@/app/infrastructure/actions';
import type { CatalogEvent as AuditEvent } from '@/server/domain/catalog-schema';
import { activeOrigins } from '@/server/domain/cloud-account-schema';
import { ContentState } from '../ui/content-state';
import styles from './accounts.module.css';
import { EventList } from './history';
import { actionLabels, options } from './labels';
export function ChangesList({
  initial,
}: {
  initial: { items: AuditEvent[]; next_cursor: string | null };
}) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [activeFilters, setActiveFilters] = useState<Record<string, string>>(
    {},
  );
  async function load(more = false) {
    setLoading(true);
    setError('');
    const query = more
      ? activeFilters
      : Object.fromEntries(
          Object.entries(filters).filter(([, value]) => value),
        );
    try {
      const result = await loadChanges({
        ...query,
        ...(more && data.next_cursor ? { cursor: data.next_cursor } : {}),
      });
      if (result.ok) {
        setData({
          items: more
            ? [...data.items, ...result.value.items]
            : result.value.items,
          next_cursor: result.value.next_cursor,
        });
        if (!more) setActiveFilters(query);
      } else setError(result.error.message);
    } catch {
      setError('Не удалось загрузить журнал. Повторите попытку.');
    } finally {
      setLoading(false);
    }
  }
  const change = (key: string, value: string | null) =>
    setFilters({ ...filters, [key]: value ?? '' });
  return (
    <Stack gap="lg">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void load();
        }}
        className={styles.filters}
      >
        <TextInput
          label="UUID объекта"
          value={filters.object_id ?? ''}
          onChange={(event) => change('object_id', event.currentTarget.value)}
        />
        <Select
          label="Тип объекта"
          placeholder="Все"
          data={['CloudAccount', 'Team', 'Host']}
          value={filters.object_type ?? null}
          onChange={(value) => change('object_type', value)}
          clearable
        />
        <Select
          label="Операция"
          placeholder="Все"
          data={options(actionLabels)}
          clearable
          value={filters.action ?? null}
          onChange={(value) => change('action', value)}
        />
        <Select
          label="Источник"
          placeholder="Все"
          data={[...activeOrigins]}
          clearable
          value={filters.origin ?? null}
          onChange={(value) => change('origin', value)}
        />
        <TextInput
          label="Подпись инициатора"
          value={filters.actor_label ?? ''}
          onChange={(event) => change('actor_label', event.currentTarget.value)}
        />
        <TextInput
          type="datetime-local"
          label="С"
          onChange={(event) =>
            change(
              'from',
              event.currentTarget.value
                ? new Date(event.currentTarget.value).toISOString()
                : '',
            )
          }
        />
        <TextInput
          type="datetime-local"
          label="По"
          onChange={(event) =>
            change(
              'to',
              event.currentTarget.value
                ? new Date(event.currentTarget.value).toISOString()
                : '',
            )
          }
        />
        <Button type="submit" variant="default" loading={loading}>
          Применить фильтры
        </Button>
      </form>
      {error && (
        <ContentState
          kind="error"
          title="Журнал недоступен"
          description={error}
          onRetry={() => {
            void load();
          }}
        />
      )}
      {loading && (
        <ContentState
          kind="loading"
          title="Загружаем изменения"
          description="Читаем журнал"
        />
      )}
      <EventList items={data.items} />
      {data.next_cursor && (
        <Button
          variant="default"
          disabled={loading}
          onClick={() => {
            void load(true);
          }}
        >
          Ещё события
        </Button>
      )}
    </Stack>
  );
}
