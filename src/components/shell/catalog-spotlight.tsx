'use client';

import { Button, getDefaultZIndex, Kbd, Select, Text } from '@mantine/core';
import { useDebouncedCallback, useReducedMotion } from '@mantine/hooks';
import { createSpotlight, Spotlight } from '@mantine/spotlight';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { useRef, useState } from 'react';
import { loadCatalogSearch } from '@/app/catalog/actions';
import { archiveOptions } from '@/components/hostings/labels';
import {
  catalogSearchMaxLength,
  entityLabels,
  entityPaths,
} from '@/server/domain/catalog-schema';
import { navigationLinks } from './navigation';
import styles from './shell.module.css';

const [searchStore, search] = createSpotlight();
const sections = navigationLinks;
const listId = 'atlas-search-results';
const optionId = (id: string) => `${listId}-${id}`;
const setOptionId = (id: string) => (button: HTMLButtonElement | null) => {
  if (button) button.id = optionId(id);
};
type SearchResult = Extract<
  Awaited<ReturnType<typeof loadCatalogSearch>>,
  { ok: true }
>['value'];

export function CatalogSpotlight({
  onNavigate,
}: {
  onNavigate: (href: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [archive, setArchive] = useState('active');
  const [results, setResults] = useState<SearchResult | 'error' | null>(null);
  const [selected, setSelected] = useState(-1);
  const requestId = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const reducedMotion = useReducedMotion();

  async function load(q: string, mode: string) {
    const request = ++requestId.current;
    try {
      const response = await loadCatalogSearch(q, mode);
      if (request === requestId.current)
        setResults(response.ok ? response.value : 'error');
    } catch {
      if (request === requestId.current) setResults('error');
    }
  }

  const loadAfterTyping = useDebouncedCallback(load, 350);
  const term = query.trim();
  function changeQuery(value: string) {
    setQuery(value);
    if (value.trim() === term) return;
    ++requestId.current;
    loadAfterTyping.cancel();
    setResults(null);
    if (value.trim()) loadAfterTyping(value.trim(), archive);
  }

  // shortcut: Spotlight 9.8 updates its selection without notifying React, revisit when the store publishes keyboard changes
  function syncSelection() {
    requestAnimationFrame(() => setSelected(searchStore.getState().selected));
  }

  const needle = term.toLowerCase();
  const byLabel = sections.filter(({ label }) =>
    label.toLowerCase().includes(needle),
  );
  const matchingSections = [
    ...byLabel,
    ...sections.filter(
      (section) =>
        !byLabel.includes(section) &&
        section.description.toLowerCase().includes(needle),
    ),
  ];
  const objects = results === 'error' ? [] : (results?.items ?? []);
  const activeId = [
    ...matchingSections.map(({ href }) => href),
    ...objects.map(({ id }) => id),
  ][selected];
  let status = '';
  if (term) {
    if (results === null) status = 'Ищем объекты…';
    else if (results === 'error') status = 'Не удалось найти объекты.';
    else if (results.total === 0)
      status = matchingSections.length
        ? 'Объекты не найдены.'
        : 'Совпадений нет. Попробуйте изменить запрос.';
    else if (results.total > objects.length)
      status = `Показано ${objects.length} из ${results.total} объектов. Уточните запрос.`;
    else status = `Найдено объектов: ${results.total}.`;
  }

  return (
    <>
      <Button
        variant="default"
        className={styles.search}
        leftSection={<MagnifyingGlassIcon size={20} aria-hidden="true" />}
        onClick={search.open}
        aria-label="Поиск по Atlas"
        aria-haspopup="dialog"
      >
        <span className={styles.searchLabel}>Найти в Atlas</span>
        <Kbd className={styles.shortcut}>⌘ / Ctrl K</Kbd>
      </Button>
      <Spotlight.Root
        yOffset="min(5rem, 3dvh)"
        store={searchStore}
        query={query}
        onQueryChange={(value) => {
          changeQuery(value);
          syncSelection();
        }}
        onSpotlightClose={() => {
          changeQuery('');
          setArchive('active');
          setSelected(-1);
        }}
        clearQueryOnClose={false}
        tagsToIgnore={[]}
        triggerOnContentEditable
        attributes={{ content: { 'aria-label': 'Поиск по Atlas' } }}
        classNames={{ actionBody: styles.searchActionBody }}
        transitionProps={{
          duration: reducedMotion ? 0 : 200,
          transition: 'pop',
        }}
      >
        <Spotlight.Search
          ref={inputRef}
          placeholder="Поиск объектов и разделов"
          aria-label="Поиск объектов и разделов"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={activeId && optionId(activeId)}
          maxLength={catalogSearchMaxLength}
          leftSection={<MagnifyingGlassIcon size={20} aria-hidden="true" />}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp')
              syncSelection();
          }}
        />
        <Select
          aria-label="Архив"
          comboboxProps={{ zIndex: getDefaultZIndex('max') + 1 }}
          mx="sm"
          my="xs"
          data={archiveOptions}
          allowDeselect={false}
          value={archive}
          onChange={(mode) => {
            if (!mode) return;
            setArchive(mode);
            loadAfterTyping.cancel();
            setResults(null);
            if (term) void load(term, mode);
          }}
        />
        <Spotlight.ActionsList
          id={listId}
          role="listbox"
          aria-label="Результаты поиска"
        >
          {matchingSections.length > 0 && (
            <Spotlight.ActionsGroup
              label="Разделы"
              role="group"
              aria-label="Разделы"
            >
              {matchingSections.map(
                ({ href, label, description, icon: Icon }) => (
                  <Spotlight.Action
                    key={href}
                    ref={setOptionId(href)}
                    role="option"
                    aria-selected={activeId === href}
                    label={label}
                    description={description}
                    leftSection={<Icon size={20} aria-hidden="true" />}
                    onClick={() => onNavigate(href)}
                  />
                ),
              )}
            </Spotlight.ActionsGroup>
          )}
          {objects.length > 0 && (
            <Spotlight.ActionsGroup
              label="Объекты"
              role="group"
              aria-label="Объекты"
            >
              {objects.map(
                ({ id, object_type, name, slug, archived_at, environment }) => (
                  <Spotlight.Action
                    key={id}
                    ref={setOptionId(id)}
                    role="option"
                    aria-selected={activeId === id}
                    label={name}
                    description={`${entityLabels[object_type]} · ${slug}${environment ? ' · ' + environment : ''}${archived_at ? ' · В архиве' : ''}`}
                    onClick={() =>
                      onNavigate(
                        `${entityPaths[object_type]}/${slug}${environment ? '?env=' + environment : ''}`,
                      )
                    }
                  />
                ),
              )}
            </Spotlight.ActionsGroup>
          )}
        </Spotlight.ActionsList>
        <Spotlight.Footer className={styles.searchFooter}>
          <Text size="sm" c="dimmed" role="status">
            {status}
          </Text>
          {results === 'error' && (
            <Button
              size="compact-sm"
              variant="subtle"
              onClick={() => {
                inputRef.current?.focus();
                setResults(null);
                void load(term, archive);
              }}
            >
              Повторить
            </Button>
          )}
        </Spotlight.Footer>
      </Spotlight.Root>
    </>
  );
}
