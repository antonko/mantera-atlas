'use client';

import {
  Alert,
  Button,
  Drawer,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core';
import { schemaResolver } from '@mantine/form';
import { notifications } from '@mantine/notifications';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  entityOperation,
  loadEntityRelationOptions,
  loadEntityRelations,
  saveEntity,
} from '@/app/catalog/actions';
import { RelationsList } from '@/components/catalog/relations';
import { ContentState } from '@/components/ui/content-state';
import { PageHeader } from '@/components/ui/page-header';
import ui from '@/components/ui/ui.module.css';
import type { RelationOptions, Relations } from '@/server/domain/catalog';
import {
  type Entity,
  entityFieldsSchemas,
  entityLabels,
  entityPaths,
  type ObjectType,
} from '@/server/domain/catalog-schema';
import type { DomainErrorBody } from '@/server/domain/cloud-account-schema';
import styles from './accounts.module.css';
import {
  type EditorFields,
  EditorFormProvider,
  EntityDetailsFields,
  EntityRelationFields,
  editable,
  editorFields,
  useEditorForm,
} from './entity-editor-fields';
import { SnapshotDiff } from './snapshot-diff';

type DrawerOptions = {
  title: string;
  onClose: () => void;
  onUpdate: (slug: string) => void;
};

type EditProps = Omit<DrawerOptions, 'title'> & {
  initial: Entity;
  type: ObjectType;
};

export function CreateEntityEditor({
  type,
  choices,
}: {
  type: ObjectType;
  choices: RelationOptions;
}) {
  return (
    <EntityEditorForm type={type} initial={null}>
      <Title order={3}>Основные сведения</Title>
      <EntityDetailsFields type={type}>
        <EntityRelationFields type={type} choices={choices} />
      </EntityDetailsFields>
    </EntityEditorForm>
  );
}

export function EditEntityDetails({ initial, type, ...drawer }: EditProps) {
  return (
    <EntityEditorForm
      type={type}
      initial={initial}
      drawer={{
        ...drawer,
        title:
          type === 'KubernetesCluster'
            ? 'Редактирование кластера'
            : 'Редактирование сведений',
      }}
      archive
    >
      <EntityDetailsFields type={type} existing autoFocus />
    </EntityEditorForm>
  );
}

export function EditEntityRelations({ initial, type, ...drawer }: EditProps) {
  const [choices, setChoices] = useState<RelationOptions>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: повторяем чтение после смены ревизии или по кнопке
  useEffect(() => {
    let current = true;
    void loadEntityRelationOptions(type)
      .then((result) => {
        if (!current) return;
        if (result.ok) setChoices(result.value);
        else setError(result.error.message);
      })
      .catch(() => {
        if (current) setError('Не удалось загрузить варианты связей.');
      });
    return () => {
      current = false;
    };
  }, [type, initial.revision, retry]);

  return (
    <EntityEditorForm
      type={type}
      initial={initial}
      drawer={{ ...drawer, title: 'Редактирование связей' }}
    >
      {choices ? (
        <Stack gap="md">
          <EntityRelationFields type={type} choices={choices} autoFocus />
        </Stack>
      ) : (
        <ContentState
          kind={error ? 'error' : 'loading'}
          title={
            error ? 'Варианты связей недоступны' : 'Загружаем варианты связей'
          }
          description={error || 'Читаем каталог для выбора целей.'}
          onRetry={
            error
              ? () => {
                  setError('');
                  setRetry((value) => value + 1);
                }
              : undefined
          }
        />
      )}
    </EntityEditorForm>
  );
}

function EntityEditorForm({
  initial,
  type,
  drawer,
  archive = false,
  children,
}: {
  initial: Entity | null;
  type: ObjectType;
  drawer?: DrawerOptions;
  archive?: boolean;
  children: ReactNode;
}) {
  const base = entityPaths[type];
  const router = useRouter();
  const inDrawer = Boolean(drawer);
  const [opened, setOpened] = useState(false);
  const [account, setAccount] = useState(initial);
  const [currentRelations, setRelations] = useState<Relations>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<DomainErrorBody | null>(null);
  const [success, setSuccess] = useState('');
  const noticeRef = useRef<string | null>(null);
  const [comment, setComment] = useState('');
  const [confirm, setConfirm] = useState<{
    action: 'archive' | 'restore' | 'discard' | 'reload' | 'leave' | 'close';
    href?: string;
    navigationKey?: string;
  } | null>(null);
  useEffect(() => {
    if (!inDrawer) return;
    // Сначала монтируется закрытая панель Mantine, затем запускается переход.
    const frame = requestAnimationFrame(() => setOpened(true));
    return () => cancelAnimationFrame(frame);
  }, [inDrawer]);
  useEffect(() => {
    if (confirm && noticeRef.current) notifications.hide(noticeRef.current);
  }, [confirm]);
  const [initialValues] = useState(() => editorFields(initial));
  const form = useEditorForm({
    mode: 'controlled',
    initialValues,
    validate: (values) =>
      schemaResolver(entityFieldsSchemas[type], { sync: true })(
        editable(type, values),
      ),
  });
  const dirty = form.isDirty() || comment.length > 0;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const formRef = useRef<HTMLFormElement>(null);
  const submitErrorRef = useRef<HTMLDivElement>(null);
  function focusError() {
    requestAnimationFrame(() =>
      (
        formRef.current?.querySelector<HTMLElement>(
          'input[data-error], textarea[data-error], [data-error] input, [data-error] textarea',
        ) ?? submitErrorRef.current
      )?.focus(),
    );
  }
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    const click = (event: MouseEvent) => {
      const link = (event.target as HTMLElement).closest('a[href]');
      if (
        !link ||
        !dirtyRef.current ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        link.getAttribute('target') === '_blank' ||
        link.getAttribute('href')?.startsWith('#')
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setConfirm({ action: 'leave', href: link.getAttribute('href') ?? '/' });
    };
    // shortcut: без Navigation API нативный Back внутри SPA не перехватывается надёжно, пересмотреть при общей защите форм
    const navigation = window.navigation;
    const navigate = (rawEvent: Event) => {
      const event = rawEvent as NavigateEvent;
      if (
        dirtyRef.current &&
        event.cancelable &&
        event.navigationType === 'traverse'
      ) {
        event.preventDefault();
        setConfirm({
          action: 'leave',
          href: event.destination.url,
          navigationKey: event.destination.key,
        });
      }
    };
    const pop = () => {
      if (inDrawer) setOpened(false);
    };
    const requestedNavigation = (event: Event) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      setConfirm({
        action: 'leave',
        href: (event as CustomEvent<{ href: string }>).detail.href,
      });
    };
    window.addEventListener('atlas:navigate', requestedNavigation);
    window.addEventListener('beforeunload', unload);
    window.addEventListener('popstate', pop);
    document.addEventListener('click', click, true);
    navigation?.addEventListener('navigate', navigate);
    return () => {
      window.removeEventListener('atlas:navigate', requestedNavigation);
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener('popstate', pop);
      document.removeEventListener('click', click, true);
      navigation?.removeEventListener('navigate', navigate);
    };
  }, [inDrawer]);
  function requestClose() {
    if (busy || confirm) return;
    if (dirty) setConfirm({ action: 'close' });
    else setOpened(false);
  }
  function failure(value: DomainErrorBody) {
    setError(value);
    if (value.issues)
      form.setErrors(
        Object.fromEntries(
          value.issues.map((issue) => [issue.path.join('.'), issue.message]),
        ),
      );
    focusError();
  }
  function accepted(saved: Entity, message: string, closePanel = false) {
    setAccount(saved);
    const values = editorFields(saved);
    form.setValues(values);
    form.resetDirty(values);
    form.clearErrors();
    setComment('');
    setError(null);
    setSuccess(message);
    dirtyRef.current = false;
    if (noticeRef.current) notifications.hide(noticeRef.current);
    if (drawer || !confirm)
      noticeRef.current = notifications.show({
        color: 'green',
        title: message,
        message: `${saved.name} · версия ${saved.revision}`,
      });
    if (drawer) {
      if (closePanel || account?.slug !== saved.slug) setOpened(false);
      drawer.onUpdate(saved.slug);
    } else {
      router.replace(`${base}/${saved.slug}`);
      router.refresh();
    }
  }
  async function save(values: EditorFields) {
    setBusy(true);
    setError(null);
    setSuccess('');
    try {
      const result = await saveEntity(type, account?.id ?? null, {
        ...editable(type, values),
        comment: comment || null,
        ...(account ? { expected_revision: account.revision } : {}),
      });
      if (result.ok) {
        accepted(result.value, 'Объект сохранён', true);
      } else failure(result.error);
    } catch {
      failure({
        code: 'NETWORK_ERROR',
        message:
          'Не удалось сохранить. Черновик остался в форме; повторите попытку.',
      });
    } finally {
      setBusy(false);
    }
  }
  async function requestArchive() {
    if (!account) return;
    if (account.archived_at) {
      setConfirm({ action: 'restore' });
      return;
    }
    setBusy(true);
    try {
      const result = await loadEntityRelations(type, account.id);
      if (result.ok) {
        setRelations(result.value);
        setConfirm({ action: 'archive' });
      } else failure(result.error);
    } catch {
      failure({
        code: 'NETWORK_ERROR',
        message: 'Не удалось проверить входящие связи. Повторите попытку.',
      });
    } finally {
      setBusy(false);
    }
  }
  async function operate() {
    if (!confirm) return;
    if (confirm.action === 'close') {
      dirtyRef.current = false;
      form.resetDirty();
      setComment('');
      setConfirm(null);
      setOpened(false);
      return;
    }
    if (confirm.action === 'discard') {
      const values = editorFields(account);
      form.setValues(values);
      form.resetDirty(values);
      form.clearErrors();
      setComment('');
      setError(null);
      setConfirm(null);
      return;
    }
    if (confirm.action === 'reload') {
      if (error?.current)
        accepted(error.current, 'Загружена актуальная версия');
      setConfirm(null);
      return;
    }
    if (confirm.action === 'leave') {
      dirtyRef.current = false;
      form.resetDirty();
      setComment('');
      setConfirm(null);
      if (drawer) setOpened(false);
      if (confirm.navigationKey && window.navigation) {
        void window.navigation
          .traverseTo(confirm.navigationKey)
          .finished?.catch(() => router.push(confirm.href ?? base));
      } else {
        const target = new URL(confirm.href ?? '/', window.location.href);
        if (target.origin === window.location.origin)
          router.push(target.pathname + target.search + target.hash);
        else window.location.assign(target.href);
      }
      return;
    }
    if (!account) return;
    setBusy(true);
    setError(null);
    try {
      const result = await entityOperation(type, account.id, confirm.action, {
        expected_revision: account.revision,
        comment: comment || null,
      });
      if (result.ok) {
        accepted(result.value, 'Изменение сохранено', true);
        setConfirm(null);
      } else {
        failure(result.error);
        setConfirm(null);
      }
    } catch {
      failure({
        code: 'NETWORK_ERROR',
        message: 'Не удалось выполнить действие. Повторите попытку.',
      });
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  }
  const draft =
    account && error?.current
      ? {
          ...account,
          ...form.values,
          slug: form.values.slug ?? account.slug,
        }
      : null;
  const archiveSection = archive && account && (
    <section className={styles.entry}>
      <Group justify="space-between">
        <div>
          <Title order={3}>Архив</Title>
          <Text size="sm" c="dimmed">
            Архивация сохраняет объект, связи, привязки и историю.
          </Text>
        </div>
        <Button variant="default" disabled={busy} onClick={requestArchive}>
          {account.archived_at ? 'Вернуть из архива' : 'Архивировать'}
        </Button>
      </Group>
    </section>
  );
  const footer = (
    <div className={drawer ? styles.drawerFooter : styles.savebar}>
      <Text size="sm" role="status">
        {busy
          ? 'Сохраняем…'
          : dirty
            ? 'Есть несохранённые изменения'
            : drawer
              ? null
              : 'Заполните обязательные поля'}
      </Text>
      <Group>
        <Button
          variant="default"
          disabled={!drawer && !dirty}
          onClick={
            drawer ? requestClose : () => setConfirm({ action: 'discard' })
          }
        >
          {drawer ? 'Отмена' : 'Отменить правки'}
        </Button>
        <Button
          type="submit"
          loading={busy}
          disabled={Boolean(account) && !dirty}
        >
          Сохранить
        </Button>
      </Group>
    </div>
  );
  const editorForm = (
    <form
      className={drawer ? styles.drawerForm : undefined}
      onSubmit={form.onSubmit(save, focusError)}
      ref={formRef}
      noValidate
    >
      <fieldset disabled={busy} className={styles.editorFieldset}>
        <Stack gap="lg" className={drawer ? styles.drawerFields : undefined}>
          {account && drawer && (
            <Text fw={600} className={styles.name}>
              {account.name}
            </Text>
          )}
          {children}
          <Textarea
            label="Комментарий к изменению"
            placeholder={drawer ? 'Необязательно' : undefined}
            value={comment}
            onChange={(event) => setComment(event.currentTarget.value)}
            maxLength={2000}
            autosize
            minRows={2}
          />
          {error && (
            <Alert
              color="red"
              title="Изменения не сохранены"
              role="alert"
              ref={submitErrorRef}
              tabIndex={-1}
            >
              <Stack gap="sm">
                <Text size="sm">{error.message}</Text>
                {error.existing && (
                  <Link
                    href={`${entityPaths[error.existing.object_type ?? type]}/${error.existing.slug}`}
                  >
                    Открыть объект {error.existing.slug}
                    {error.existing.archived_at ? ' (в архиве)' : ''}
                  </Link>
                )}
                {error.current && draft && (
                  <>
                    <Text size="sm">
                      Ваш черновик сохранён в форме. Слева — актуальная версия,
                      справа — ваш черновик.
                    </Text>
                    <SnapshotDiff
                      before={error.current}
                      after={draft}
                      fields={Object.keys(
                        entityFieldsSchemas[type].shape,
                      ).filter(
                        (field) =>
                          JSON.stringify(
                            (
                              error.current as unknown as Record<
                                string,
                                unknown
                              >
                            )[field],
                          ) !==
                          JSON.stringify(
                            (draft as unknown as Record<string, unknown>)[
                              field
                            ],
                          ),
                      )}
                    />
                    <Button
                      variant="default"
                      onClick={() => setConfirm({ action: 'reload' })}
                    >
                      Загрузить актуальную версию
                    </Button>
                  </>
                )}
              </Stack>
            </Alert>
          )}
          {success && (
            <Alert color="green" role="status">
              {success}
            </Alert>
          )}
          {archiveSection}
          {!drawer && footer}
        </Stack>
        {drawer && footer}
      </fieldset>
    </form>
  );
  const confirmation = (
    <Modal
      opened={Boolean(confirm)}
      onClose={() => {
        if (!busy) setConfirm(null);
      }}
      title={
        confirm?.action === 'close'
          ? 'Закрыть редактор без сохранения?'
          : confirm?.action === 'leave'
            ? 'Покинуть страницу?'
            : confirm?.action === 'discard'
              ? 'Отменить несохранённые правки?'
              : confirm?.action === 'reload'
                ? 'Загрузить актуальную версию?'
                : confirm?.action === 'archive'
                  ? 'Архивировать объект?'
                  : 'Вернуть объект из архива?'
      }
      closeButtonProps={{ 'aria-label': 'Закрыть подтверждение' }}
      closeOnEscape={!busy}
      closeOnClickOutside={!busy}
    >
      <Stack>
        <Text>
          {confirm &&
          ['close', 'discard', 'reload', 'leave'].includes(confirm.action)
            ? 'Несохранённые изменения будут потеряны. Можно отменить действие и вернуться к черновику.'
            : 'Данные и существующие связи останутся в каталоге и истории.'}
        </Text>
        {confirm?.action === 'archive' && currentRelations && (
          <RelationsList data={currentRelations} incomingOnly />
        )}
        {dirty &&
          (!drawer ||
            confirm?.action === 'archive' ||
            confirm?.action === 'restore') && (
            <Alert color="yellow">
              Есть несохранённые правки. После операции они будут заменены
              сохранёнными данными.
            </Alert>
          )}
        <Group justify="end">
          <Button
            variant="default"
            disabled={busy}
            data-autofocus={inDrawer || undefined}
            onClick={() => setConfirm(null)}
          >
            Отмена
          </Button>
          <Button loading={busy} onClick={operate}>
            Подтвердить
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
  if (drawer) {
    return (
      <>
        <Drawer.Root
          opened={opened}
          onClose={requestClose}
          onExitTransitionEnd={drawer.onClose}
          position="right"
          size="min(100%, 48rem)"
          padding="lg"
          classNames={{
            content: styles.sideDrawerContent,
            header: styles.sideDrawerHeader,
            body: styles.drawerEditorBody,
          }}
          returnFocus={false}
          trapFocus={!confirm}
          closeOnEscape={false}
          closeOnClickOutside={!busy && !confirm}
        >
          <Drawer.Overlay />
          <Drawer.Content
            p={0}
            onKeyDownCapture={(event) => {
              if (
                event.key === 'Escape' &&
                !event.nativeEvent.isComposing &&
                event.target instanceof HTMLElement &&
                event.target.dataset.mantineStopPropagation !== 'true'
              ) {
                event.stopPropagation();
                requestClose();
              }
            }}
          >
            <Drawer.Header>
              <Drawer.Title>{drawer.title}</Drawer.Title>
              {!busy && <Drawer.CloseButton aria-label="Закрыть редактор" />}
            </Drawer.Header>
            <Drawer.Body>
              <EditorFormProvider form={form}>{editorForm}</EditorFormProvider>
            </Drawer.Body>
          </Drawer.Content>
        </Drawer.Root>
        {confirmation}
      </>
    );
  }
  return (
    <div className={styles.stack}>
      <PageHeader
        title={
          type === 'Organization'
            ? 'Создать организацию'
            : `Создать: ${entityLabels[type].toLowerCase()}`
        }
        description={
          type === 'Team'
            ? 'Команда технической ответственности'
            : type === 'Organization'
              ? undefined
              : 'Объект production-каталога'
        }
      />
      <div className={ui.surfaceStack}>
        <section className={ui.card}>
          <EditorFormProvider form={form}>{editorForm}</EditorFormProvider>
        </section>
      </div>
      {confirmation}
    </div>
  );
}
