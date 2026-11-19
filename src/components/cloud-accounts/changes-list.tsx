'use client';
import {
  Button,
  CloseButton,
  Select,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useDebouncedCallback } from '@mantine/hooks';
import { useRef, useState } from 'react';
import { loadChanges } from '@/app/catalog/actions';
import { ContentState } from '@/components/ui/content-state';
import type { CatalogEvent as AuditEvent } from '@/server/domain/catalog-schema';
import { objectTypes } from '@/server/domain/catalog-schema';
import { origins } from '@/server/domain/cloud-account-schema';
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
  const requestId = useRef(0);
  async function load(more = false, values = filters) {
    const request = ++requestId.current;
    setLoading(true);
    setError('');
    const query = more
      ? activeFilters
      : Object.fromEntries(Object.entries(values).filter(([, value]) => value));
    try {
      const result = await loadChanges({
        ...query,
        ...(query.from
          ? { from: new Date(`${query.from}+03:00`).toISOString() }
          : {}),
        ...(query.to
          ? { to: new Date(`${query.to}+03:00`).toISOString() }
          : {}),
        ...(more && data.next_cursor ? { cursor: data.next_cursor } : {}),
      });
      if (request !== requestId.current) return;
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
      if (request === requestId.current)
        setError('Не удалось загрузить журнал. Повторите попытку.');
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }
  const search = useDebouncedCallback((values: Record<string, string>) => {
    void load(false, values);
  }, 350);
  const change = (key: string, value: string | null, immediate = false) => {
    const next = { ...filters, [key]: value ?? '' };
    setFilters(next);
    ++requestId.current;
    search.cancel();
    if (immediate || !value) void load(false, next);
    else search(next);
  };
  return (
    <Stack gap="lg">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          search.cancel();
          void load();
        }}
        className={`${styles.fields} ${styles.changeFilters}`}
      >
        <TextInput
          label="UUID объекта"
          rightSectionPointerEvents="all"
          rightSection={
            filters.object_id ? (
              <CloseButton
                aria-label="Очистить: UUID объекта"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => change('object_id', '')}
              />
            ) : null
          }
          value={filters.object_id ?? ''}
          onChange={(event) => change('object_id', event.currentTarget.value)}
        />
        <Select
          label="Тип объекта"
          placeholder="Все"
          data={[...objectTypes]}
          value={filters.object_type ?? null}
          onChange={(value) => change('object_type', value, true)}
          clearable
          clearButtonProps={{ 'aria-label': 'Очистить фильтр' }}
        />
        <Select
          label="Операция"
          placeholder="Все"
          data={options(actionLabels)}
          clearable
          clearButtonProps={{ 'aria-label': 'Очистить фильтр' }}
          value={filters.action ?? null}
          onChange={(value) => change('action', value, true)}
        />
        <Select
          label="Источник"
          placeholder="Все"
          data={[...origins]}
          clearable
          clearButtonProps={{ 'aria-label': 'Очистить фильтр' }}
          value={filters.origin ?? null}
          onChange={(value) => change('origin', value, true)}
        />
        <TextInput
          label="Подпись инициатора"
          rightSectionPointerEvents="all"
          rightSection={
            filters.actor_label ? (
              <CloseButton
                aria-label="Очистить: Подпись инициатора"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => change('actor_label', '')}
              />
            ) : null
          }
          value={filters.actor_label ?? ''}
          onChange={(event) => change('actor_label', event.currentTarget.value)}
        />
        <TextInput
          type="datetime-local"
          label="С (МСК)"
          value={filters.from ?? ''}
          onChange={(event) => change('from', event.currentTarget.value)}
        />
        <TextInput
          type="datetime-local"
          label="По (МСК)"
          value={filters.to ?? ''}
          onChange={(event) => change('to', event.currentTarget.value)}
        />
        <Button
          variant="subtle"
          color="gray"
          size="compact-sm"
          justify="flex-start"
          className={styles.filterReset}
          disabled={!Object.values(filters).some(Boolean)}
          onClick={() => {
            search.cancel();
            setFilters({});
            void load(false, {});
          }}
        >
          Сбросить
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
      <Text size="sm" c="dimmed" role="status" aria-live="polite">
        {loading ? 'Обновляем журнал…' : `Событий: ${data.items.length}`}
      </Text>
      <div aria-busy={loading}>
        {!data.items.length && Object.values(activeFilters).some(Boolean) ? (
          <ContentState
            kind="empty"
            title="Ничего не найдено"
            description="Измените или сбросьте фильтры журнала."
          />
        ) : (
          <EventList items={data.items} />
        )}
      </div>
      {data.next_cursor && (
        <Button
          variant="default"
          disabled={loading || search.isPending()}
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
