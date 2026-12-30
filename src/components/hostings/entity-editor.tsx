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
  loadArchivePlan,
  loadEntityRelationOptions,
  saveEntity,
} from '@/app/catalog/actions';
import { RelationsList } from '@/components/catalog/relations';
import { ContentState } from '@/components/ui/content-state';
import type { previewArchive, RelationOptions } from '@/server/domain/catalog';
import {
  createSchemas,
  type Entity,
  entityFieldsSchemas,
  entityPaths,
  type ObjectType,
} from '@/server/domain/catalog-schema';
import type { DomainErrorBody } from '@/server/domain/hosting-schema';
import {
  type EditorFields,
  EditorFormProvider,
  EntityDetailsFields,
  EntityRelationFields,
  editable,
  editorFields,
  useEditorForm,
} from './entity-editor-fields';
import styles from './hostings.module.css';
import { showsExternalKeys } from './labels';
import { SnapshotDiff } from './snapshot-diff';

type DrawerOptions = {
  archiveReason?: string | null;
  copying?: boolean;
  initialEnvironment?: string;
  title: string;
  onClose: () => void;
  onUpdate: (slug: string) => void;
};

type EditProps = Omit<DrawerOptions, 'title'> & {
  initial: Entity;
  type: ObjectType;
};

export function CreateEntityEditor(
  props: DrawerOptions & {
    type: ObjectType;
  },
) {
  return <EntityEditorWithRelations {...props} initial={null} />;
}

export function EditEntityDetails({ initial, type, ...drawer }: EditProps) {
  if (type === 'ExternalSystem')
    return (
      <EntityEditorWithRelations
        {...drawer}
        initial={initial}
        type={type}
        title="Редактирование сведений"
      />
    );

  return (
    <EntityEditorForm
      type={type}
      initial={initial}
      drawer={{
        ...drawer,
        title:
          type === 'KubernetesCluster'
            ? 'Редактирование кластера'
            : 'environment' in initial
              ? 'Сведения · ' + initial.environment
              : 'Редактирование сведений',
      }}
      archive
      requireHostingKind
    >
      <EntityDetailsFields type={type} existing autoFocus />
    </EntityEditorForm>
  );
}

export function EditEntityRelations({ initial, type, ...drawer }: EditProps) {
  return (
    <EntityEditorWithRelations
      {...drawer}
      section="relations"
      initial={initial}
      type={type}
      title={
        'environment' in initial
          ? (drawer.copying ? 'Проверка копии · ' : 'Связи · ') +
            initial.environment
          : 'Редактирование связей'
      }
    />
  );
}

function EntityEditorWithRelations({
  initial,
  type,
  section = 'details',
  ...drawer
}: DrawerOptions & {
  initial: Entity | null;
  type: ObjectType;
  section?: 'details' | 'relations';
}) {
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
  }, [type, initial?.revision, retry]);

  const relations = choices ? (
    <EntityRelationFields
      type={type}
      choices={choices}
      configurationOnly={drawer.copying}
      objectId={initial?.id}
      autoFocus={section === 'relations'}
    />
  ) : (
    <ContentState
      kind={error ? 'error' : 'loading'}
      title={error ? 'Варианты связей недоступны' : 'Загружаем варианты связей'}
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
  );

  return (
    <EntityEditorForm
      type={type}
      initial={initial}
      drawer={drawer}
      canSave={!!choices}
      archive={!!initial && section === 'details'}
      requireHostingKind={!initial}
    >
      {section === 'relations' ? (
        <Stack gap="md">{relations}</Stack>
      ) : (
        <>
          {!choices && relations}
          <EntityDetailsFields type={type} existing={!!initial} autoFocus>
            {choices && relations}
          </EntityDetailsFields>
        </>
      )}
    </EntityEditorForm>
  );
}

function EntityEditorForm({
  initial,
  type,
  drawer,
  archive = false,
  canSave = true,
  requireHostingKind = false,
  children,
}: {
  initial: Entity | null;
  type: ObjectType;
  drawer: DrawerOptions;
  archive?: boolean;
  canSave?: boolean;
  requireHostingKind?: boolean;
  children: ReactNode;
}) {
  const base = entityPaths[type];
  const router = useRouter();
  const [opened, setOpened] = useState(false);
  const [entity, setEntity] = useState(initial);
  const [plan, setPlan] =
    useState<Awaited<ReturnType<typeof previewArchive>>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<DomainErrorBody | null>(null);
  const [success, setSuccess] = useState('');
  const noticeRef = useRef<string | null>(null);
  const [comment, setComment] = useState('');
  const [confirm, setConfirm] = useState<{
    action: 'archive' | 'reload' | 'leave' | 'close';
    href?: string;
    navigationKey?: string;
  } | null>(null);
  useEffect(() => {
    // Сначала монтируется закрытая панель Mantine, затем запускается переход.
    const frame = requestAnimationFrame(() => setOpened(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (confirm && noticeRef.current) notifications.hide(noticeRef.current);
  }, [confirm]);
  const [initialValues] = useState(() => ({
    ...editorFields(initial),
    ...(drawer.initialEnvironment && {
      environment: drawer.initialEnvironment,
    }),
  }));
  const form = useEditorForm({
    mode: 'controlled',
    initialValues,
    validate: (values) =>
      schemaResolver(
        type === 'Hosting' && requireHostingKind
          ? createSchemas.Hosting
          : entityFieldsSchemas[type],
        { sync: true },
      )(editable(type, values)),
  });
  const dirty =
    (drawer.copying && !success) || form.isDirty() || comment.length > 0;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const formRef = useRef<HTMLFormElement>(null);
  const submitErrorRef = useRef<HTMLDivElement>(null);
  function focusError() {
    requestAnimationFrame(() =>
      (
        formRef.current?.querySelector<HTMLElement>(
          'input[aria-invalid="true"], textarea[aria-invalid="true"]',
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
    const pop = () => setOpened(false);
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
  }, []);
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
    setEntity(saved);
    const values = editorFields(saved);
    form.setValues(values);
    form.resetDirty(values);
    form.clearErrors();
    setComment('');
    setError(null);
    setSuccess(message);
    dirtyRef.current = false;
    if (noticeRef.current) notifications.hide(noticeRef.current);
    noticeRef.current = notifications.show({
      color: 'green',
      title: message,
      message: `${saved.name} · версия ${saved.revision}`,
    });
    if (closePanel || entity?.slug !== saved.slug) setOpened(false);
    drawer.onUpdate(saved.slug);
  }
  async function save(values: EditorFields) {
    if (busy || !canSave) return;
    setBusy(true);
    setError(null);
    setSuccess('');
    try {
      const result = await saveEntity(type, entity?.id ?? null, {
        ...editable(type, values),
        ...(type === 'Hosting' &&
          !values.hosting_kind && { hosting_kind: undefined }),
        comment: comment || null,
        ...(entity ? { expected_revision: entity.revision } : {}),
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
  async function requestArchive(changed = false) {
    if (!entity) return;

    setBusy(true);
    try {
      const result = await loadArchivePlan(type, entity.id);
      if (result.ok) {
        setPlan(
          changed || result.value.expected_revision !== entity.revision
            ? {
                ...result.value,
                message:
                  'Объект или связи изменились. Проверьте данные ещё раз. ' +
                  result.value.message,
              }
            : result.value,
        );
        setConfirm({ action: 'archive' });
      } else failure(result.error);
    } catch {
      failure({
        code: 'NETWORK_ERROR',
        message: 'Не удалось проверить связи. Повторите попытку.',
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
    if (confirm.action === 'reload') {
      if (error?.current) {
        const current = error.current;
        if (
          entity &&
          'environment' in entity &&
          'environment' in current &&
          entity.environment !== current.environment
        ) {
          const url = new URL(window.location.href);
          url.pathname = entityPaths.Service + '/' + current.slug;
          url.searchParams.set('env', current.environment);
          dirtyRef.current = false;
          setOpened(false);
          router.replace(url.pathname + url.search, { scroll: false });
          notifications.show({
            color: 'orange',
            message:
              'Выбранное окружение больше недоступно. Открыто ' +
              current.environment,
          });
        } else accepted(current, 'Загружена актуальная версия');
      }
      setConfirm(null);
      return;
    }
    if (confirm.action === 'leave') {
      dirtyRef.current = false;
      form.resetDirty();
      setComment('');
      setConfirm(null);
      setOpened(false);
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
    if (!entity) return;
    setBusy(true);
    setError(null);
    try {
      const result = await entityOperation(type, entity.id, confirm.action, {
        expected_revision: plan?.expected_revision,
        plan_id: plan?.plan_id,
        comment: comment || null,
      });
      if (result.ok) {
        accepted(result.value, 'Изменение сохранено', true);
        setConfirm(null);
      } else if (
        ['PROPOSAL_CHANGED', 'REVISION_CONFLICT'].includes(result.error.code)
      ) {
        setConfirm(null);
        await requestArchive(true);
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
    entity && error?.current
      ? {
          ...entity,
          ...form.values,
          slug: form.values.slug ?? entity.slug,
        }
      : null;
  const archiveSection = archive && entity && (
    <section className={styles.entry}>
      <Group justify="space-between">
        <div>
          <Title order={3}>Архив</Title>
          <Text size="sm" c="dimmed">
            {drawer.archiveReason ??
              'При архивировании все связи объекта удаляются. История сохраняется.'}
          </Text>
        </div>
        <Button
          variant="default"
          disabled={busy || !!drawer.archiveReason}
          onClick={() => requestArchive()}
        >
          Архивировать
        </Button>
      </Group>
    </section>
  );
  const footer = (
    <div className={styles.drawerFooter}>
      <Text size="sm" role="status">
        {busy ? 'Сохраняем…' : dirty ? 'Есть несохранённые изменения' : null}
      </Text>
      <Group>
        <Button variant="default" onClick={requestClose}>
          Отмена
        </Button>
        <Button
          type="submit"
          loading={busy}
          disabled={!canSave || (Boolean(entity) && !dirty)}
        >
          Сохранить
        </Button>
      </Group>
    </div>
  );
  const editorForm = (
    <form
      className={styles.drawerForm}
      onSubmit={form.onSubmit(save, focusError)}
      ref={formRef}
      noValidate
    >
      <fieldset disabled={busy} className={styles.editorFieldset}>
        <Stack gap="lg" className={styles.drawerFields}>
          {entity && (
            <Text fw={600} className={styles.name}>
              {entity.name}
            </Text>
          )}
          {children}
          <Textarea
            label="Комментарий к изменению"
            placeholder="Необязательно"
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
                          (field !== 'external_keys' ||
                            showsExternalKeys(type)) &&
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
        </Stack>
        {footer}
      </fieldset>
    </form>
  );
  const confirmation = (
    <Modal
      opened={Boolean(confirm)}
      styles={{ header: { position: 'static' } }}
      onClose={() => {
        if (!busy) setConfirm(null);
      }}
      title={
        confirm?.action === 'close'
          ? 'Закрыть редактор без сохранения?'
          : confirm?.action === 'leave'
            ? 'Покинуть страницу?'
            : confirm?.action === 'reload'
              ? 'Загрузить актуальную версию?'
              : 'Архивировать объект?'
      }
      closeButtonProps={{ 'aria-label': 'Закрыть подтверждение' }}
      closeOnEscape={!busy}
      closeOnClickOutside={!busy}
    >
      <Stack>
        <Text>
          {confirm && ['close', 'reload', 'leave'].includes(confirm.action)
            ? 'Несохранённые изменения будут потеряны. Можно отменить действие и вернуться к черновику.'
            : plan?.message}
        </Text>
        {confirm?.action === 'archive' && plan && (
          <RelationsList data={plan.relations} />
        )}
        {dirty && confirm?.action === 'archive' && (
          <Alert color="yellow">
            Есть несохранённые правки. После операции они будут заменены
            сохранёнными данными.
          </Alert>
        )}
        <Group justify="end">
          <Button
            variant="default"
            disabled={busy}
            data-autofocus={confirm?.action === 'archive' ? undefined : true}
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
