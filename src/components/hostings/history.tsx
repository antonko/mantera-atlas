'use client';
import {
  Alert,
  Badge,
  Button,
  Divider,
  Drawer,
  Group,
  Modal,
  SegmentedControl,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { useFocusReturn, useMediaQuery } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { entityOperation, loadEntityHistory } from '@/app/catalog/actions';
import { fieldLabels } from '@/catalog-field-labels';
import {
  type CatalogEvent as AuditEvent,
  configurations,
  type Entity,
  entityLabels,
  entityPaths,
  type ObjectType,
  type Service,
} from '@/server/domain/catalog-schema';
import { ContentState } from '../ui/content-state';
import styles from './hostings.module.css';
import { actionLabels } from './labels';
import { SnapshotDiff } from './snapshot-diff';

const eventTime = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Europe/Moscow',
});

export const originLabels: Record<AuditEvent['origin'], string> = {
  web: 'Веб',
  mcp: 'MCP',
  chat: 'Чат',
  import: 'Импорт',
};

const actorLabels = {
  user: 'Сотрудник',
  system: 'Система',
};

type HistoryObject = {
  id: string;
  type: ObjectType;
  revision: number;
  name: string;
};

type RestoreVersion = (
  target: number,
  expected: number,
) => Promise<string | undefined>;

function eventTitle(event: AuditEvent) {
  if (event.object_type === null)
    return event.owner_id
      ? 'Раскладка схемы · ' + (event.owner_name ?? event.owner_id)
      : 'Раскладка общей архитектуры';
  return entityLabels[event.object_type] + ' · ' + event.after.name;
}

function eventDiff(event: AuditEvent) {
  const { before, after, environment } = event;
  if (event.object_type === 'Service' && environment && event.before) {
    const scoped = (value: Service) => {
      const config = configurations(value).find(
        (c) => c.environment === environment,
      );
      return {
        ...config,
        external_keys: value.external_keys.filter(
          (k) => !k.environment || k.environment === environment,
        ),
      };
    };
    const left = scoped(event.before),
      right = scoped(event.after);
    const fields = Array.from(
      new Set([...Object.keys(left), ...Object.keys(right)]),
    ).filter(
      (key) =>
        JSON.stringify(left[key as keyof typeof left]) !==
        JSON.stringify(right[key as keyof typeof right]),
    );
    return { fields, before: left, after: right };
  }
  return {
    before,
    after,
    fields:
      event.object_type === 'Organization' ||
      event.object_type === 'Environment'
        ? event.changed_fields.filter((field) => field !== 'external_keys')
        : event.changed_fields,
  };
}

function incomingChanges(event: AuditEvent, id: string, name: string) {
  const diff = eventDiff(event);
  const before = (diff.before ?? {}) as Record<string, unknown>;
  const after = diff.after as Record<string, unknown>;
  const matches = (value: unknown): unknown => {
    if (value === id) return name;
    if (
      Array.isArray(value) &&
      value.some(
        (v) =>
          v &&
          typeof v === 'object' &&
          'environment' in v &&
          'dependencies' in v,
      )
    ) {
      return value.flatMap((config) =>
        Object.entries(config).flatMap(([field, links]) => {
          if (!Array.isArray(links)) return [];
          const filtered = matches(links) as unknown[];
          return filtered.length
            ? [{ environment: config.environment, [field]: filtered }]
            : [];
        }),
      );
    }
    if (Array.isArray(value))
      return value
        .filter(
          (item) =>
            item &&
            typeof item === 'object' &&
            Object.values(item).includes(id),
        )
        .map((item) =>
          Object.fromEntries(
            Object.entries(item).map(([key, entry]) => [
              key,
              entry === id ? name : entry,
            ]),
          ),
        );
    return null;
  };
  const hasMatch = (value: unknown) =>
    Array.isArray(value) ? value.length > 0 : value !== null;
  const fields = diff.fields.filter((field) => {
    const oldValue = matches(before[field]);
    const newValue = matches(after[field]);
    return (
      (hasMatch(oldValue) || hasMatch(newValue)) &&
      JSON.stringify(oldValue) !== JSON.stringify(newValue)
    );
  });
  const oldValues = fields.map((field) => matches(before[field]));
  const newValues = fields.map((field) => matches(after[field]));
  const hadLink = oldValues.some(hasMatch);
  const hasLink = newValues.some(hasMatch);
  const label = !hadLink
    ? 'Связь добавлена'
    : !hasLink
      ? 'Связь удалена'
      : 'Связь изменена';
  return {
    label,
    fields,
    before: Object.fromEntries(
      fields.map((field) => [field, matches(before[field])]),
    ),
    after: Object.fromEntries(
      fields.map((field) => [field, matches(after[field])]),
    ),
  };
}

export function EventList({
  items,
  object,
  onRestore,
}: {
  items: AuditEvent[];
  object?: HistoryObject;
  onRestore?: RestoreVersion;
}) {
  const [selected, setSelected] = useState<AuditEvent | null>(null);
  const [opened, setOpened] = useState(false);
  useFocusReturn({ opened });

  if (!items.length && !opened)
    return (
      <ContentState
        kind="empty"
        title="Изменений пока нет"
        description="Здесь появится история сохранений объектов."
      />
    );

  return (
    <>
      {/* biome-ignore lint/a11y/noRedundantRoles: Safari убирает семантику списка при list-style: none. */}
      <ul className={styles.historyList} role="list">
        {items.map((event) => {
          const own =
            object?.id === event.object_id &&
            object?.type === event.object_type;
          const current = own && object.revision === event.revision;
          const fields =
            object && !own && event.object_type !== null
              ? incomingChanges(event, object.id, object.name).fields
              : eventDiff(event).fields;
          return (
            <li key={event.event_id}>
              <UnstyledButton
                className={styles.historyRow}
                w="100%"
                aria-haspopup="dialog"
                onClick={() => {
                  setSelected(event);
                  setOpened(true);
                }}
              >
                <Group
                  component="span"
                  justify="space-between"
                  wrap="nowrap"
                  gap="xs"
                >
                  <Stack component="span" gap={4} miw={0}>
                    <Group component="span" gap="xs">
                      <Text span fw={600}>
                        {object && !own && event.object_type !== null
                          ? incomingChanges(event, object.id, object.name).label
                          : `${actionLabels[event.action]} · версия ${event.revision}`}
                      </Text>
                      {event.environment && (
                        <Badge tt="none" color="gray">
                          {event.environment}
                        </Badge>
                      )}
                      {current && (
                        <Badge size="sm" tt="none">
                          Текущая
                        </Badge>
                      )}
                      {object && !own && event.object_type !== null && (
                        <Badge size="sm" tt="none" color="gray">
                          Входящее изменение
                        </Badge>
                      )}
                    </Group>
                    {!own && (
                      <Text span size="sm">
                        {eventTitle(event)}
                      </Text>
                    )}
                    <Text span size="sm">
                      {fields.length > 0
                        ? fields
                            .slice(0, 3)
                            .map((field) => fieldLabels[field] ?? field)
                            .join(', ')
                        : 'Нет изменений для отображения'}
                      {fields.length > 3 && ` +${fields.length - 3}`}
                    </Text>
                    <Text span size="xs" c="dimmed">
                      <time dateTime={event.occurred_at}>
                        {eventTime.format(new Date(event.occurred_at))} МСК
                      </time>
                      {' · '}
                      {originLabels[event.origin]}
                      {' · '}
                      {event.actor_label ?? actorLabels[event.actor_kind]}
                    </Text>
                  </Stack>
                  <CaretRightIcon
                    size={18}
                    className={styles.historyCaret}
                    aria-hidden="true"
                  />
                </Group>
              </UnstyledButton>
            </li>
          );
        })}
      </ul>
      <EventDrawer
        event={selected}
        object={object}
        onRestore={onRestore}
        opened={opened}
        onClose={() => setOpened(false)}
      />
    </>
  );
}

function EventDrawer({
  event,
  object,
  onRestore,
  opened,
  onClose,
}: {
  event: AuditEvent | null;
  object?: HistoryObject;
  onRestore?: RestoreVersion;
  opened: boolean;
  onClose: () => void;
}) {
  const [expected, setExpected] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [operationError, setOperationError] = useState('');
  const own =
    event &&
    object?.id === event.object_id &&
    object.type === event.object_type;
  const target = event?.revision;
  const canRestore =
    own && target !== undefined && target < object.revision && onRestore;

  async function restore() {
    if (!onRestore || target === undefined || expected === null || saving)
      return;
    setSaving(true);
    try {
      const error = await onRestore(target, expected);
      if (error) setOperationError(error);
      else onClose();
    } catch {
      setOperationError('Не удалось откатить версию. Повторите попытку.');
    } finally {
      setExpected(null);
      setSaving(false);
    }
  }

  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      onExitTransitionEnd={() => setOperationError('')}
      position="right"
      size="min(100%, 48rem)"
      padding="lg"
      title={
        event &&
        (object && !own && event.object_type !== null
          ? 'Изменение входящей связи'
          : `${actionLabels[event.action]} · версия ${target}`)
      }
      classNames={{
        content: styles.sideDrawerContent,
        header: styles.sideDrawerHeader,
        body: styles.historyDrawerBody,
      }}
      closeButtonProps={{ 'aria-label': 'Закрыть подробности изменения' }}
      returnFocus={false}
      trapFocus={expected === null}
      closeOnEscape={expected === null}
      closeOnClickOutside={expected === null}
    >
      {event && (
        <Stack gap="lg" className={styles.historyDrawer}>
          <Stack gap={4}>
            <Text fw={600}>{eventTitle(event)}</Text>
            {object && !own && event.object_type !== null && (
              <Text
                component={Link}
                href={`/changes?object_id=${event.object_id}`}
                size="sm"
              >
                Найти события объекта в журнале
              </Text>
            )}
            <Text size="sm" c="dimmed">
              {eventTime.format(new Date(event.occurred_at))} МСК
            </Text>
            {event.reverted_to_revision !== null && (
              <Text size="sm">
                Восстановлена версия {event.reverted_to_revision}
              </Text>
            )}
          </Stack>
          {canRestore ? (
            <div>
              <Button
                variant="light"
                onClick={() => {
                  setOperationError('');
                  setExpected(object.revision);
                }}
              >
                Откатить к версии {target}
              </Button>
            </div>
          ) : (
            object &&
            event.object_type !== null && (
              <Text size="sm" c="dimmed">
                {own
                  ? 'Для восстановления выберите предыдущую версию объекта.'
                  : 'Это входящее изменение. Восстановление доступно в истории объекта-источника.'}
              </Text>
            )
          )}
          {operationError && (
            <Alert color="red" role="alert">
              {operationError}
            </Alert>
          )}
          <Divider />
          <Stack gap="sm">
            <Title order={3} size="h4">
              Сравнение изменений
            </Title>
            <SnapshotDiff
              {...(object && !own && event.object_type !== null
                ? incomingChanges(event, object.id, object.name)
                : eventDiff(event))}
            />
          </Stack>
          <Divider />
          <Stack gap="sm">
            <Title order={3} size="h4">
              Сведения о событии
            </Title>
            <Stack component="dl" gap="xs" m={0}>
              {[
                ['Источник', originLabels[event.origin]],
                [
                  'Автор',
                  event.actor_label
                    ? `${event.actor_label} · ${actorLabels[event.actor_kind]}`
                    : actorLabels[event.actor_kind],
                ],
                ...(event.actor_user_id
                  ? [['UUID сотрудника', event.actor_user_id]]
                  : []),
                ...(event.object_type === null
                  ? [
                      ['UUID схемы', event.diagram_id],
                      ...(event.owner_id
                        ? [['UUID объекта', event.owner_id]]
                        : []),
                    ]
                  : [['UUID объекта', event.object_id]]),
                ['UUID события', event.event_id],
                ['UUID транзакции', event.transaction_id],
                ...(event.comment ? [['Комментарий', event.comment]] : []),
              ].map(([label, value]) => (
                <div key={label}>
                  <Text component="dt" size="xs" c="dimmed">
                    {label}
                  </Text>
                  <Text
                    component="dd"
                    size="sm"
                    m={0}
                    style={{ whiteSpace: 'pre-wrap' }}
                  >
                    {value}
                  </Text>
                </div>
              ))}
            </Stack>
          </Stack>
        </Stack>
      )}
      <Modal
        opened={expected !== null}
        onClose={() => setExpected(null)}
        title={`Откатить к версии ${target}?`}
        withCloseButton={!saving}
        closeOnEscape={!saving}
        closeOnClickOutside={!saving}
      >
        <Stack>
          <Text>
            {event?.object_type === 'Organization'
              ? 'Будет восстановлено состояние организации из выбранной версии.'
              : 'Вернутся поля, внешние ключи и допустимые исходящие связи. Связи, удалённые при архивировании, не вернутся. Текущие замены сохранятся.'}{' '}
            Откат создаст новую версию объекта и сохранит историю.
          </Text>
          <Group justify="flex-end">
            <Button
              variant="default"
              disabled={saving}
              data-autofocus
              onClick={() => setExpected(null)}
            >
              Отмена
            </Button>
            <Button loading={saving} onClick={() => void restore()}>
              Подтвердить откат
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Drawer>
  );
}

type HistoryPage = {
  items: AuditEvent[];
  next_cursor: string | null;
};

export function CatalogHistory({
  canEdit,
  id,
  slug,
  type,
  revision,
  name,
  initial,
  environment,
}: HistoryObject & {
  canEdit: boolean;
  slug: string;
  environment?: string;
  initial: Record<'own' | 'incoming', HistoryPage> & {
    allEnvironments?: HistoryPage;
  };
}) {
  const router = useRouter();
  const narrow = useMediaQuery('(max-width: 36em)');
  const [savedRevision, setSavedRevision] = useState(revision);
  const currentRevision = Math.max(revision, savedRevision);
  const [pagination, setPagination] = useState<{
    initial: HistoryPage;
    data: HistoryPage;
    error?: string;
  }>();
  const [moreLoading, setMoreLoading] = useState(false);
  const [scope, setScope] = useState<keyof typeof initial>('own');
  const first = initial[scope] ?? initial.own;
  const page = pagination?.initial === first ? pagination : undefined;
  const data = page?.data ?? first;

  async function loadMore() {
    if (!data.next_cursor || moreLoading) return;
    setMoreLoading(true);
    setPagination({ initial: first, data });
    try {
      const result = await loadEntityHistory(type, id, {
        cursor: data.next_cursor,
        ...(scope === 'own' && { environment }),
        scope: scope === 'allEnvironments' ? 'own' : scope,
      });
      if (result.ok) {
        setPagination({
          initial: first,
          data: {
            items: [...data.items, ...result.value.items],
            next_cursor: result.value.next_cursor,
          },
        });
      } else
        setPagination({ initial: first, data, error: result.error.message });
    } catch {
      setPagination({
        initial: first,
        data,
        error: 'Не удалось загрузить следующие события',
      });
    } finally {
      setMoreLoading(false);
    }
  }

  function refresh(current: Entity) {
    setSavedRevision(current.revision);
    setScope('own');
    setPagination(undefined);
    const url = new URL(window.location.href);
    if (
      environment &&
      'environment' in current &&
      !configurations(current).some((c) => c.environment === environment)
    )
      url.searchParams.set('env', current.environment);
    url.pathname = `${entityPaths[type]}/${current.slug}`;
    if (current.slug !== slug || url.search !== window.location.search)
      router.replace(url.pathname + url.search, { scroll: false });
    else router.refresh();
  }

  async function restoreVersion(target: number, expected: number) {
    const result = await entityOperation(type, id, 'revert', {
      expected_revision: expected,
      target_revision: target,
    });
    if (result.ok) {
      notifications.show({
        title: `Версия ${target} восстановлена`,
        message: `Создана версия ${result.value.revision}.`,
        color: 'green',
      });
      refresh(result.value);
      return;
    }
    const current = result.error.current;
    if (current) {
      const message = `Объект изменился. Просмотрите версию ${current.revision} перед повторным откатом.`;
      if (current.slug !== slug) {
        notifications.show({
          title: 'Откат остановлен',
          message,
          color: 'orange',
        });
      }
      refresh(current);
      return message;
    }
    return result.error.message;
  }

  return (
    <Stack>
      {environment && (
        <Text size="sm" c="dimmed">
          В разделе «Все окружения» доступны и удалённые конфигурации. Входящие
          связи показаны для всех окружений. Откат восстанавливает сервис
          целиком.
        </Text>
      )}
      <SegmentedControl
        className={styles.historyScope}
        orientation={narrow ? 'vertical' : 'horizontal'}
        aria-label="Раздел истории"
        value={scope}
        disabled={moreLoading}
        onChange={(value) => {
          setScope(
            value === 'allEnvironments'
              ? 'allEnvironments'
              : value === 'incoming'
                ? 'incoming'
                : 'own',
          );
          setPagination(undefined);
        }}
        data={[
          {
            value: 'own',
            label: environment ? 'Выбранное окружение' : 'Изменения объекта',
          },
          ...(environment
            ? [{ value: 'allEnvironments', label: 'Все окружения' }]
            : []),
          { value: 'incoming', label: 'Входящие связи' },
        ]}
      />
      <EventList
        items={data.items}
        object={{ id, type, name, revision: currentRevision }}
        onRestore={canEdit ? restoreVersion : undefined}
      />
      {page?.error && (
        <Alert color="red" role="alert">
          {page.error}
        </Alert>
      )}
      {data.next_cursor && (
        <Button
          variant="default"
          loading={moreLoading}
          onClick={() => void loadMore()}
        >
          {page?.error ? 'Повторить загрузку' : 'Ещё события'}
        </Button>
      )}
    </Stack>
  );
}
