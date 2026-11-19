'use client';
import {
  Alert,
  Badge,
  Button,
  Divider,
  Drawer,
  Group,
  Modal,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { useFocusReturn } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { entityOperation, loadEntityHistory } from '@/app/catalog/actions';
import {
  type CatalogEvent as AuditEvent,
  entityLabels,
  entityPaths,
  type ObjectType,
} from '@/server/domain/catalog-schema';
import { ContentState } from '../ui/content-state';
import styles from './accounts.module.css';
import { actionLabels } from './labels';

export const fieldLabels: Record<string, string> = {
  contact: 'Контакт',
  kind: 'Вид',
  hostname: 'Hostname',
  url: 'URL репозитория',
  default_branch: 'Основная ветка',
  ip_addresses: 'IP-адреса',
  stack: 'Стек',
  management: 'Управление кластером',
  host_ids: 'Серверы запуска',
  kubernetes_cluster_ids: 'Kubernetes-кластеры запуска',
  host_id: 'Сервер',
  kubernetes_cluster_id: 'Kubernetes-кластер',
  cloud_scope: 'Папка / проект / сеть',
  cloud_account_id: 'Облачный аккаунт',
  owner_team_id: 'Команда-владелец',
  name: 'Название',
  slug: 'Slug',
  description: 'Описание',
  provider: 'Площадка',
  account_identifier: 'ID облака / аккаунта или логин',
  billing_entity: 'Юрлицо-плательщик',
  lifecycle: 'Состояние',
  criticality: 'Критичность',
  links: 'Ссылки',
  external_keys: 'Внешние ключи',
  archived_at: 'Архив',
  id: 'UUID',
};
function show(value: unknown) {
  return value == null
    ? '—'
    : typeof value === 'string'
      ? value
      : JSON.stringify(value, null, 2);
}
export function SnapshotDiff({
  before,
  after,
  fields,
}: {
  before: object | null;
  after: object;
  fields: string[];
}) {
  return (
    <Stack gap="md">
      {fields.length === 0 && (
        <Text size="sm" c="dimmed">
          Значения полей не изменились.
        </Text>
      )}
      {fields.map((field) => (
        <div key={field}>
          <Text fw={500} size="sm">
            {fieldLabels[field] ?? field}
          </Text>
          <div className={styles.diff}>
            <div className={styles.diffBefore}>
              <Text size="xs" fw={600}>
                − До
              </Text>
              <pre className={styles.pre}>
                {show(
                  before ? (before as Record<string, unknown>)[field] : null,
                )}
              </pre>
            </div>
            <div className={styles.diffAfter}>
              <Text size="xs" fw={600}>
                + После
              </Text>
              <pre className={styles.pre}>
                {show((after as Record<string, unknown>)[field])}
              </pre>
            </div>
          </div>
        </div>
      ))}
    </Stack>
  );
}
const eventTime = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Europe/Moscow',
});

const originLabels: Record<AuditEvent['origin'], string> = {
  web: 'Веб',
  mcp: 'MCP',
  import: 'Импорт',
  api: 'API',
};

const actorLabels = {
  anonymous: 'anonymous',
  agent: 'Агент',
  system: 'Система',
};

type HistoryObject = {
  id: string;
  type: ObjectType;
  revision: number;
};

type RestoreVersion = (
  target: number,
  expected: number,
) => Promise<string | undefined>;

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
      <Stack component="ul" gap="xs" m={0} p={0} style={{ listStyle: 'none' }}>
        {items.map((event) => {
          const own =
            object?.id === event.object_id &&
            object?.type === event.object_type;
          const current = own && object.revision === event.revision;
          const fields = event.changed_fields;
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
                        {actionLabels[event.action]} · версия {event.revision}
                      </Text>
                      {current && (
                        <Badge size="sm" tt="none">
                          Текущая
                        </Badge>
                      )}
                      {object && !own && (
                        <Badge size="sm" tt="none" color="gray">
                          Входящее изменение
                        </Badge>
                      )}
                    </Group>
                    {!own && (
                      <Text span size="sm">
                        {entityLabels[event.object_type]} · {event.after.name}
                      </Text>
                    )}
                    <Text span size="sm">
                      {fields.length > 0
                        ? fields
                            .slice(0, 3)
                            .map((field) => fieldLabels[field] ?? field)
                            .join(', ')
                        : 'Без изменений полей'}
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
      </Stack>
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
      title={event && `${actionLabels[event.action]} · версия ${target}`}
      classNames={{
        content: styles.historyDrawerContent,
        header: styles.historyDrawerHeader,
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
            <Text fw={600}>{event.after.name}</Text>
            <Text size="sm" c="dimmed">
              {entityLabels[event.object_type]} ·{' '}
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
            object && (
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
              before={event.before}
              after={event.after}
              fields={event.changed_fields}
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
                  'Инициатор',
                  event.actor_label
                    ? `${event.actor_label} · ${event.actor_kind}${event.actor_kind === 'anonymous' ? ' (неподтверждённая подпись)' : ''}`
                    : actorLabels[event.actor_kind],
                ],
                ['UUID объекта', event.object_id],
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
            Будут восстановлены поля, исходящие связи, внешние ключи и статус
            архива выбранной версии. Откат создаст новую версию объекта и
            сохранит историю.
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

export function AccountHistory({
  id,
  slug,
  type,
  revision,
}: HistoryObject & { slug: string }) {
  const router = useRouter();
  const [savedRevision, setSavedRevision] = useState(revision);
  const currentRevision = Math.max(revision, savedRevision);
  const [items, setItems] = useState<AuditEvent[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [retry, setRetry] = useState(0);
  const requestId = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: перечитываем историю после записи и при повторной попытке
  useEffect(() => {
    const request = ++requestId.current;
    setLoading(true);
    setMoreLoading(false);
    setError('');
    setMoreError('');
    void loadEntityHistory(type, id, {})
      .then((result) => {
        if (request !== requestId.current) return;
        if (result.ok) {
          setItems(result.value.items);
          setCursor(result.value.next_cursor);
        } else setError(result.error.message);
      })
      .catch(() => {
        if (request === requestId.current)
          setError('Не удалось загрузить историю');
      })
      .finally(() => {
        if (request === requestId.current) setLoading(false);
      });
    return () => {
      ++requestId.current;
    };
  }, [id, type, currentRevision, retry]);

  async function loadMore() {
    const request = ++requestId.current;
    setMoreLoading(true);
    setMoreError('');
    try {
      const result = await loadEntityHistory(type, id, { cursor });
      if (request !== requestId.current) return;
      if (result.ok) {
        setItems((previous) => [...previous, ...result.value.items]);
        setCursor(result.value.next_cursor);
      } else setMoreError(result.error.message);
    } catch {
      if (request === requestId.current)
        setMoreError('Не удалось загрузить следующие события');
    } finally {
      if (request === requestId.current) setMoreLoading(false);
    }
  }

  function refresh(current: { revision: number; slug: string }) {
    setSavedRevision(current.revision);
    if (current.slug !== slug) {
      router.replace(
        `${entityPaths[type]}/${current.slug}${window.location.search}`,
        { scroll: false },
      );
    } else {
      router.refresh();
    }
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
      {loading && !items.length && (
        <ContentState
          kind="loading"
          title="Загружаем историю"
          description="Читаем события объекта."
        />
      )}
      {error && (
        <ContentState
          kind="error"
          title="История недоступна"
          description={error}
          onRetry={() => setRetry((value) => value + 1)}
        />
      )}
      {(items.length > 0 || (!loading && !error)) && (
        <EventList
          items={items}
          object={{ id, type, revision: currentRevision }}
          onRestore={restoreVersion}
        />
      )}
      {moreError && (
        <Alert color="red" role="alert">
          {moreError}
        </Alert>
      )}
      {cursor && (
        <Button
          variant="default"
          disabled={loading || !!error}
          loading={moreLoading}
          onClick={() => void loadMore()}
        >
          {moreError ? 'Повторить загрузку' : 'Ещё события'}
        </Button>
      )}
    </Stack>
  );
}
