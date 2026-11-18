'use client';
import {
  Accordion,
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  Stack,
  Text,
  VisuallyHidden,
} from '@mantine/core';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { entityOperation, loadEntityHistory } from '@/app/catalog/actions';
import {
  type CatalogEvent as AuditEvent,
  entityLabels,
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
      {fields.map((field) => (
        <div key={field}>
          <Text fw={500} size="sm">
            {fieldLabels[field] ?? field}
          </Text>
          <div className={styles.diff}>
            <div className={styles.diffBefore}>
              <VisuallyHidden>До изменения</VisuallyHidden>
              <span className={styles.diffMarker} aria-hidden="true">
                −
              </span>
              <pre className={styles.pre}>
                {show(
                  before ? (before as Record<string, unknown>)[field] : null,
                )}
              </pre>
            </div>
            <div className={styles.diffAfter}>
              <VisuallyHidden>После изменения</VisuallyHidden>
              <span className={styles.diffMarker} aria-hidden="true">
                +
              </span>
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
export function EventList({
  items,
  onRevert,
  currentRevision,
  objectId,
}: {
  items: AuditEvent[];
  onRevert?: (revision: number) => void;
  currentRevision?: number;
  objectId?: string;
}) {
  if (!items.length)
    return (
      <ContentState
        kind="empty"
        title="Изменений пока нет"
        description="Здесь появится история сохранений объектов."
      />
    );
  return (
    <Accordion>
      {items.map((event) => (
        <Accordion.Item value={event.event_id} key={event.event_id}>
          <Accordion.Control>
            <Group gap="sm">
              <Text fw={500}>
                {actionLabels[event.action]} · версия {event.revision}
              </Text>
              <Badge color="gray">{event.origin}</Badge>
            </Group>
            <Text size="sm" c="dimmed">
              {new Date(event.occurred_at).toLocaleString('ru-RU', {
                timeZone: 'Europe/Moscow',
              })}{' '}
              · {event.actor_label ?? 'anonymous'} ·{' '}
              {entityLabels[event.object_type]} · {event.after.name}
            </Text>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap="md">
              <Text size="sm">
                {event.actor_kind}
                {event.actor_label
                  ? ` · ${event.actor_label} (неподтверждённая подпись)`
                  : ''}
              </Text>
              {event.comment && <Text size="sm">{event.comment}</Text>}
              <SnapshotDiff
                before={event.before}
                after={event.after}
                fields={event.changed_fields}
              />
              {onRevert &&
                event.object_id === objectId &&
                event.revision !== currentRevision && (
                  <Button
                    variant="default"
                    onClick={() => onRevert(event.revision)}
                  >
                    Откатить к версии {event.revision}
                  </Button>
                )}
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      ))}
    </Accordion>
  );
}
export function AccountHistory({
  id,
  type = 'CloudAccount',
  revision,
}: {
  id: string;
  type?: ObjectType;
  revision: number;
}) {
  const router = useRouter();
  const [savedRevision, setSavedRevision] = useState(revision);
  const currentRevision = Math.max(revision, savedRevision);
  const [targetRevision, setTargetRevision] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [operationError, setOperationError] = useState('');
  const [items, setItems] = useState<AuditEvent[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: новая ревизия и повторная попытка требуют перечитать историю
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void loadEntityHistory(type, id, {})
      .then((result) => {
        if (!active) return;
        if (result.ok) {
          setItems(result.value.items);
          setCursor(result.value.next_cursor);
        } else setError(result.error.message);
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setError('Не удалось загрузить историю');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [id, type, currentRevision, retry]);
  if (loading)
    return (
      <ContentState
        kind="loading"
        title="Загружаем историю"
        description="Читаем события объекта"
      />
    );
  if (error)
    return (
      <ContentState
        kind="error"
        title="История недоступна"
        description={error}
        onRetry={() => setRetry((value) => value + 1)}
      />
    );
  return (
    <Stack>
      <EventList
        items={items}
        objectId={id}
        currentRevision={currentRevision}
        onRevert={(target) => {
          setOperationError('');
          setTargetRevision(target);
        }}
      />
      <Modal
        opened={targetRevision !== null}
        onClose={() => {
          if (!saving) setTargetRevision(null);
        }}
        title={`Откатить к версии ${targetRevision}?`}
        closeButtonProps={{ 'aria-label': 'Закрыть подтверждение' }}
        closeOnEscape={!saving}
        closeOnClickOutside={!saving}
      >
        <Stack>
          <Text>
            Поля, связи и внешние привязки будут восстановлены из выбранной
            версии. История сохранится.
          </Text>
          {operationError && (
            <Alert color="red" role="alert">
              {operationError}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button
              variant="default"
              disabled={saving}
              onClick={() => setTargetRevision(null)}
            >
              Отмена
            </Button>
            <Button
              loading={saving}
              onClick={async () => {
                if (targetRevision === null) return;
                setSaving(true);
                setOperationError('');
                try {
                  const result = await entityOperation(type, id, 'revert', {
                    expected_revision: currentRevision,
                    target_revision: targetRevision,
                  });
                  if (result.ok) {
                    setSavedRevision(result.value.revision);
                    setTargetRevision(null);
                    router.refresh();
                  } else {
                    setOperationError(result.error.message);
                    if (result.error.current) {
                      setSavedRevision(result.error.current.revision);
                      router.refresh();
                    }
                  }
                } catch {
                  setOperationError(
                    'Не удалось откатить версию. Повторите попытку.',
                  );
                } finally {
                  setSaving(false);
                }
              }}
            >
              Подтвердить
            </Button>
          </Group>
        </Stack>
      </Modal>
      {cursor && (
        <Button
          variant="default"
          onClick={async () => {
            setLoading(true);
            try {
              const result = await loadEntityHistory(type, id, { cursor });
              if (result.ok) {
                setItems([...items, ...result.value.items]);
                setCursor(result.value.next_cursor);
              } else setError(result.error.message);
            } catch {
              setError('Не удалось загрузить историю');
            } finally {
              setLoading(false);
            }
          }}
        >
          Ещё события
        </Button>
      )}
    </Stack>
  );
}
