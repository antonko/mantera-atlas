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
import {
  Suspense,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import { loadChanges } from '@/app/catalog/actions';
import { ContentState } from '@/components/ui/content-state';
import type { CatalogEvent as AuditEvent } from '@/server/domain/catalog-schema';
import { entityLabels, objectTypes } from '@/server/domain/catalog-schema';
import { EventList, originLabels } from './history';
import styles from './hostings.module.css';
import { actionLabels, options } from './labels';

type ChangesPage = { items: AuditEvent[]; next_cursor: string | null };
type InitialChanges = ReturnType<typeof loadChanges>;

export function ChangesList({
  initial,
  filters: defaults,
}: {
  initial: InitialChanges;
  filters: Record<string, string>;
}) {
  const [data, setData] = useState<ChangesPage>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState(defaults);
  const [activeFilters, setActiveFilters] = useState(defaults);
  const requestId = useRef(0);
  async function load(values = filters, previous?: ChangesPage) {
    const request = ++requestId.current;
    setLoading(true);
    setError('');
    const query = previous
      ? activeFilters
      : Object.fromEntries(Object.entries(values).filter(([, value]) => value));
    try {
      const result = await loadChanges({
        ...query,
        ...(previous?.next_cursor ? { cursor: previous.next_cursor } : {}),
      });
      if (request !== requestId.current) return;
      if (result.ok) {
        setData({
          items: previous
            ? [...previous.items, ...result.value.items]
            : result.value.items,
          next_cursor: result.value.next_cursor,
        });
        if (!previous) {
          setActiveFilters(query);
          const params = new URLSearchParams(query).toString();
          window.history.replaceState(
            null,
            '',
            window.location.pathname + (params ? '?' + params : ''),
          );
        }
      } else setError(result.error.message);
    } catch {
      if (request === requestId.current)
        setError('Не удалось загрузить журнал. Повторите попытку.');
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }
  const refresh = useEffectEvent(() => {
    void load(activeFilters);
  });
  useEffect(() => {
    const onSaved = () => refresh();
    window.addEventListener('atlas:chat-saved', onSaved);
    return () => window.removeEventListener('atlas:chat-saved', onSaved);
  }, []);

  const search = useDebouncedCallback((values: Record<string, string>) => {
    void load(values);
  }, 350);
  const change = (key: string, value: string | null, immediate = false) => {
    const next = { ...filters, [key]: value ?? '' };
    setFilters(next);
    ++requestId.current;
    search.cancel();
    if (immediate || !value) void load(next);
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
          data={objectTypes.map((value) => ({
            value,
            label: entityLabels[value],
          }))}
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
          data={options(originLabels)}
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
            void load({});
          }}
        >
          Сбросить
        </Button>
      </form>
      <Suspense
        fallback={
          <ContentState
            kind="loading"
            title="Загружаем журнал"
            description="Читаем события каталога."
          />
        }
      >
        <ChangesResults
          data={data}
          initial={initial}
          loading={loading}
          error={error}
          filtered={Object.values(activeFilters).some(Boolean)}
          moreDisabled={loading || search.isPending()}
          onRetry={() => void load()}
          onMore={(previous) => void load(activeFilters, previous)}
        />
      </Suspense>
    </Stack>
  );
}

function ChangesResults({
  data,
  initial,
  loading,
  error,
  filtered,
  moreDisabled,
  onRetry,
  onMore,
}: {
  data?: ChangesPage;
  initial: InitialChanges;
  loading: boolean;
  error: string;
  filtered: boolean;
  moreDisabled: boolean;
  onRetry: () => void;
  onMore: (previous: ChangesPage) => void;
}) {
  const result = data ? { ok: true as const, value: data } : use(initial);
  const message = error || (result.ok ? '' : result.error.message);
  return (
    <Stack gap="lg">
      {message && (
        <ContentState
          kind="error"
          title="Журнал недоступен"
          description={message}
          onRetry={onRetry}
        />
      )}
      {result.ok && (
        <>
          <Text size="sm" c="dimmed" role="status" aria-live="polite">
            {loading
              ? 'Обновляем журнал…'
              : `Событий: ${result.value.items.length}`}
          </Text>
          <div aria-busy={loading}>
            {!result.value.items.length && filtered ? (
              <ContentState
                kind="empty"
                title="Ничего не найдено"
                description="Измените или сбросьте фильтры журнала."
              />
            ) : (
              <EventList items={result.value.items} />
            )}
          </div>
          {result.value.next_cursor && (
            <Button
              variant="default"
              disabled={moreDisabled}
              onClick={() => onMore(result.value)}
            >
              Ещё события
            </Button>
          )}
        </>
      )}
      {!result.ok && loading && (
        <Text size="sm" c="dimmed" role="status">
          Обновляем журнал…
        </Text>
      )}
    </Stack>
  );
}
