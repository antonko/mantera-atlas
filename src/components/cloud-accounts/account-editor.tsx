'use client';

import {
  Alert,
  Anchor,
  Badge,
  Button,
  Drawer,
  Group,
  Modal,
  Select,
  Stack,
  TagsInput,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { useFocusReturn } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import {
  entityOperation,
  loadEntityRelations,
  saveEntity,
} from '@/app/catalog/actions';
import { RelationsList } from '@/components/catalog/relations';
import type { RelationOptions, Relations } from '@/server/domain/catalog';
import {
  dataResourceFieldsSchema,
  type Entity,
  entityFieldsSchemas,
  entityLabels,
  entityPaths,
  hostFieldsSchema,
  kubernetesClusterFieldsSchema,
  type ObjectType,
  placementFields,
  placementTargets,
  repositoryFieldsSchema,
  teamFieldsSchema,
} from '@/server/domain/catalog-schema';
import {
  accountFieldsSchema,
  type DomainErrorBody,
  safeUrlSchema,
} from '@/server/domain/cloud-account-schema';
import { PageHeader } from '../ui/page-header';
import ui from '../ui/ui.module.css';
import styles from './accounts.module.css';
import { SnapshotDiff } from './history';
import {
  clusterManagementLabels,
  criticalityLabels,
  dataResourceKindLabels,
  lifecycleLabels,
  options,
  repositoryKindLabels,
} from './labels';

const editorSchema = accountFieldsSchema
  .extend(hostFieldsSchema.shape)
  .extend(teamFieldsSchema.pick({ contact: true }).shape)
  .extend(repositoryFieldsSchema.pick({ default_branch: true }).shape)
  .extend({
    management: kubernetesClusterFieldsSchema.shape.management,
    host_id: dataResourceFieldsSchema.shape.host_id,
    kubernetes_cluster_id: dataResourceFieldsSchema.shape.kubernetes_cluster_id,
  })
  .extend({
    url: safeUrlSchema.optional(),
    kind: hostFieldsSchema.shape.kind
      .or(repositoryFieldsSchema.shape.kind)
      .or(dataResourceFieldsSchema.shape.kind)
      .default(null),
  });
type EditorFields = z.infer<typeof editorSchema>;
function fields(account: Entity | null): EditorFields {
  const withoutName = editorSchema.omit({ name: true, provider: true });
  return {
    ...withoutName.parse({
      ...Object.fromEntries(
        Object.entries(account ?? {}).filter(
          ([key]) => key in withoutName.shape,
        ),
      ),
    }),
    name: account?.name ?? '',
    url: account && 'url' in account ? account.url : '',
    provider: account && 'provider' in account ? account.provider : '',
  };
}

function editable(type: ObjectType, values: EditorFields) {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([key]) => key in entityFieldsSchemas[type].shape,
    ),
  );
}

export type EditorScope = 'details' | 'relations';

export function AccountEditor({
  initial,
  type = 'CloudAccount',
  choices = [],
  relations,
  drawer,
}: {
  initial: Entity | null;
  type?: ObjectType;
  choices?: RelationOptions;
  relations?: Relations;
  drawer?: {
    scope: EditorScope;
    onClose: () => void;
    onUpdate: (slug: string) => void;
  };
}) {
  const base = entityPaths[type];
  const router = useRouter();
  const inDrawer = Boolean(drawer);
  const relationsOnly = drawer?.scope === 'relations';
  const detailsOnly = drawer?.scope === 'details';
  const [opened, setOpened] = useState(false);
  const [account, setAccount] = useState(initial);
  const [currentRelations, setRelations] = useState(relations);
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
  const returnFocus = useFocusReturn({ opened, shouldReturnFocus: false });
  useEffect(() => {
    if (!inDrawer) return;
    // Сначала монтируется закрытая панель Mantine, затем запускается переход.
    const frame = requestAnimationFrame(() => setOpened(true));
    return () => cancelAnimationFrame(frame);
  }, [inDrawer]);
  useEffect(() => {
    if (confirm && noticeRef.current) notifications.hide(noticeRef.current);
  }, [confirm]);
  const form = useForm<EditorFields>({
    mode: 'controlled',
    initialValues: fields(initial),
    validate: (values) =>
      schemaResolver(entityFieldsSchemas[type], { sync: true })(
        editable(type, values),
      ),
  });
  const schemaFields = entityFieldsSchemas[type].shape;
  const relationChoices = (
    target: ObjectType,
    selected: readonly (string | null)[],
  ) =>
    choices
      .filter(
        (choice) =>
          choice.object_type === target &&
          (!choice.archived_at || selected.includes(choice.id)),
      )
      .map((choice) => ({
        value: choice.id,
        label: `${choice.name} · ${choice.slug}${choice.archived_at ? ' (в архиве)' : ''}`,
      }));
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
  function accepted(saved: Entity, message: string, showDetails = false) {
    setAccount(saved);
    form.setValues(fields(saved));
    form.resetDirty(fields(saved));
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
      if (showDetails || account?.slug !== saved.slug) setOpened(false);
      drawer.onUpdate(saved.slug);
    } else if (showDetails) {
      router.replace(`${base}/${saved.slug}`);
      router.refresh();
    } else if (account && account.slug !== saved.slug) {
      router.replace(`${base}/${saved.slug}/edit`);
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
      form.setValues(fields(account));
      form.resetDirty(fields(account));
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
        accepted(result.value, 'Изменение сохранено', inDrawer);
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
  const relationFields = (
    <>
      {'owner_team_id' in schemaFields && (
        <Select
          label="Команда-владелец (собственная)"
          data-autofocus={relationsOnly || undefined}
          description={
            relationsOnly
              ? 'Без собственной команды владелец наследуется от облачного аккаунта.'
              : undefined
          }
          placeholder="Не указана"
          searchable
          openOnFocus={!relationsOnly}
          clearable
          clearButtonProps={{ 'aria-label': 'Очистить команду' }}
          data={relationChoices('Team', [form.values.owner_team_id])}
          {...form.getInputProps('owner_team_id')}
        />
      )}
      {type === 'DataResource' ? (
        <Select
          label="Место размещения"
          placeholder="Выберите аккаунт, сервер или кластер"
          searchable
          clearable
          clearButtonProps={{ 'aria-label': 'Очистить размещение' }}
          nothingFoundMessage="Площадки не найдены"
          data={placementFields.map((field) => ({
            group: {
              cloud_account_id: 'Облачные аккаунты',
              host_id: 'Серверы',
              kubernetes_cluster_id: 'Kubernetes-кластеры',
            }[field],
            items: relationChoices(placementTargets[field], [
              form.values[field],
            ]),
          }))}
          value={
            form.values.cloud_account_id ??
            form.values.host_id ??
            form.values.kubernetes_cluster_id
          }
          error={
            form.errors.cloud_account_id ??
            form.errors.host_id ??
            form.errors.kubernetes_cluster_id
          }
          onChange={(id) => {
            const target = choices.find(
              (choice) => choice.id === id,
            )?.object_type;
            form.setValues({
              cloud_account_id: target === 'CloudAccount' ? id : null,
              host_id: target === 'Host' ? id : null,
              kubernetes_cluster_id: target === 'KubernetesCluster' ? id : null,
            });
          }}
        />
      ) : (
        'cloud_account_id' in schemaFields && (
          <Select
            label="Облачный аккаунт"
            placeholder="Не указан"
            searchable
            openOnFocus={!relationsOnly}
            clearable
            clearButtonProps={{
              'aria-label': 'Очистить облачный аккаунт',
            }}
            data={relationChoices('CloudAccount', [
              form.values.cloud_account_id,
            ])}
            {...form.getInputProps('cloud_account_id')}
          />
        )
      )}
    </>
  );
  const archive = account && (
    <section className={drawer ? styles.entry : ui.card}>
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
              : account
                ? 'Все изменения сохранены'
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
          {relationsOnly ? (
            <Stack gap="md">{relationFields}</Stack>
          ) : (
            <>
              {!drawer && <Title order={3}>Основные сведения</Title>}
              <div className={styles.fields}>
                <TextInput
                  label="Название"
                  data-autofocus={detailsOnly || undefined}
                  withAsterisk
                  maxLength={200}
                  {...form.getInputProps('name')}
                />
                {type === 'CloudAccount' && (
                  <>
                    <TextInput
                      label="Площадка"
                      withAsterisk
                      maxLength={200}
                      {...form.getInputProps('provider')}
                    />
                    <TextInput
                      label="ID облака / аккаунта или логин"
                      maxLength={500}
                      value={form.values.account_identifier ?? ''}
                      onChange={(event) =>
                        form.setFieldValue(
                          'account_identifier',
                          event.currentTarget.value || null,
                        )
                      }
                      error={form.errors.account_identifier}
                    />
                    <TextInput
                      label="Юрлицо-плательщик"
                      maxLength={500}
                      value={form.values.billing_entity ?? ''}
                      onChange={(event) =>
                        form.setFieldValue(
                          'billing_entity',
                          event.currentTarget.value || null,
                        )
                      }
                      error={form.errors.billing_entity}
                    />
                  </>
                )}
                <TextInput
                  label="Slug"
                  description={
                    account
                      ? 'Меняется только явно. Старый адрес перестанет работать.'
                      : 'Если оставить пустым, получим из названия.'
                  }
                  value={form.values.slug ?? ''}
                  onChange={(event) =>
                    form.setFieldValue(
                      'slug',
                      event.currentTarget.value || undefined,
                    )
                  }
                  error={form.errors.slug}
                  maxLength={100}
                />
                {type !== 'Team' && (
                  <>
                    <Select
                      label="Состояние"
                      data={options(lifecycleLabels)}
                      allowDeselect={false}
                      {...form.getInputProps('lifecycle')}
                    />
                    {type !== 'Repository' && (
                      <Select
                        label="Критичность"
                        data={options(criticalityLabels)}
                        clearable
                        placeholder="Не указана"
                        {...form.getInputProps('criticality')}
                      />
                    )}
                  </>
                )}
                {type === 'Team' && (
                  <TextInput
                    label="Контакт"
                    maxLength={500}
                    value={form.values.contact ?? ''}
                    onChange={(event) =>
                      form.setFieldValue(
                        'contact',
                        event.currentTarget.value || null,
                      )
                    }
                    error={form.errors.contact}
                  />
                )}
                {type === 'Repository' && (
                  <>
                    <TextInput
                      label="URL репозитория"
                      type="url"
                      withAsterisk
                      maxLength={2000}
                      {...form.getInputProps('url')}
                    />
                    <Select
                      label="Вид репозитория"
                      clearable
                      data={options(repositoryKindLabels)}
                      {...form.getInputProps('kind')}
                    />
                    <TextInput
                      label="Основная ветка"
                      maxLength={250}
                      value={form.values.default_branch ?? ''}
                      onChange={(event) =>
                        form.setFieldValue(
                          'default_branch',
                          event.currentTarget.value || null,
                        )
                      }
                      error={form.errors.default_branch}
                    />
                  </>
                )}
                {type === 'Host' && (
                  <>
                    <Select
                      label="Вид сервера"
                      data={[
                        { value: 'vm', label: 'Виртуальная машина' },
                        { value: 'bare-metal', label: 'Физический сервер' },
                      ]}
                      clearable
                      {...form.getInputProps('kind')}
                    />
                    <TextInput
                      label="Hostname"
                      maxLength={500}
                      value={form.values.hostname ?? ''}
                      onChange={(event) =>
                        form.setFieldValue(
                          'hostname',
                          event.currentTarget.value || null,
                        )
                      }
                      error={form.errors.hostname}
                    />
                    <TagsInput
                      label="IP-адреса"
                      description="IPv4 и IPv6 без маски сети. Enter добавляет адрес."
                      maxTags={100}
                      {...form.getInputProps('ip_addresses')}
                      error={
                        form.errors.ip_addresses ??
                        Object.entries(form.errors).find(([key]) =>
                          key.startsWith('ip_addresses.'),
                        )?.[1]
                      }
                    />
                  </>
                )}
                {type === 'DataResource' && (
                  <Select
                    label="Движок"
                    withAsterisk
                    data={options(dataResourceKindLabels)}
                    allowDeselect={false}
                    {...form.getInputProps('kind')}
                  />
                )}
                {type === 'KubernetesCluster' && (
                  <Select
                    label="Управление кластером"
                    data={options(clusterManagementLabels)}
                    clearable
                    clearButtonProps={{
                      'aria-label': 'Очистить управление кластером',
                    }}
                    {...form.getInputProps('management')}
                  />
                )}
                {'cloud_scope' in schemaFields && (
                  <TextInput
                    label="Папка / проект / сеть"
                    maxLength={2000}
                    value={form.values.cloud_scope ?? ''}
                    onChange={(event) =>
                      form.setFieldValue(
                        'cloud_scope',
                        event.currentTarget.value || null,
                      )
                    }
                    error={form.errors.cloud_scope}
                  />
                )}
                {!detailsOnly && relationFields}
              </div>
              {'stack' in schemaFields && (
                <Stack gap="sm">
                  <Group justify="space-between">
                    <Title order={3}>Стек</Title>
                    <Button
                      variant="default"
                      size="sm"
                      disabled={form.values.stack.length >= 50}
                      onClick={() =>
                        form.insertListItem('stack', {
                          name: '',
                          version: '',
                        })
                      }
                    >
                      Добавить компонент
                    </Button>
                  </Group>
                  <Text size="sm" c="red">
                    {form.errors.stack}
                  </Text>
                  {form.values.stack.map((_, index) => (
                    <div
                      key={form.key(`stack.${index}`)}
                      className={styles.row}
                    >
                      <TextInput
                        className={styles.rowField}
                        label={`Компонент ${index + 1}`}
                        {...form.getInputProps(`stack.${index}.name`)}
                      />
                      <TextInput
                        className={styles.rowField}
                        label={`Версия ${index + 1}`}
                        maxLength={50}
                        {...form.getInputProps(`stack.${index}.version`)}
                      />
                      <Button
                        variant="default"
                        aria-label={`Удалить компонент ${index + 1}`}
                        onClick={() => form.removeListItem('stack', index)}
                      >
                        Удалить
                      </Button>
                    </div>
                  ))}
                </Stack>
              )}
              <Textarea
                label="Описание (Markdown)"
                autosize
                minRows={3}
                maxLength={20000}
                value={form.values.description ?? ''}
                onChange={(event) =>
                  form.setFieldValue(
                    'description',
                    event.currentTarget.value || null,
                  )
                }
                error={form.errors.description}
              />
              <div>
                <Group justify="space-between">
                  <Title order={3}>Ссылки</Title>
                  <Button
                    variant="default"
                    size="sm"
                    disabled={form.values.links.length >= 50}
                    onClick={() =>
                      form.insertListItem('links', { title: '', url: '' })
                    }
                  >
                    Добавить ссылку
                  </Button>
                </Group>
                <Text size="sm" c="dimmed" mt="xs">
                  Документация, консоли и адреса staging; только http/https без
                  логина и пароля.
                </Text>
                {form.values.links.map((_link, index) => (
                  <div
                    key={form.key(`links.${index}`)}
                    className={`${styles.row} ${styles.entry}`}
                  >
                    <TextInput
                      className={styles.rowField}
                      label={`Название ссылки ${index + 1}`}
                      {...form.getInputProps(`links.${index}.title`)}
                    />
                    <TextInput
                      className={styles.rowField}
                      label={`URL ссылки ${index + 1}`}
                      {...form.getInputProps(`links.${index}.url`)}
                    />
                    <Button
                      variant="default"
                      onClick={() => form.removeListItem('links', index)}
                      aria-label={`Удалить ссылку ${index + 1}`}
                    >
                      Удалить
                    </Button>
                    {safeUrlSchema.safeParse(form.values.links[index].url)
                      .success && (
                      <Anchor
                        href={form.values.links[index].url}
                        target="_blank"
                        rel="noopener noreferrer"
                        size="sm"
                      >
                        Открыть ссылку {index + 1}
                      </Anchor>
                    )}
                  </div>
                ))}
              </div>
              <div className={styles.externalKeys}>
                <Group justify="space-between">
                  <Title order={3}>Внешние ключи</Title>
                  <Button
                    variant="default"
                    size="sm"
                    disabled={form.values.external_keys.length >= 50}
                    onClick={() =>
                      form.insertListItem('external_keys', {
                        key: '',
                        url: null,
                      })
                    }
                  >
                    Добавить внешний ключ
                  </Button>
                </Group>
                <Text size="sm" c="dimmed" mt="xs">
                  Укажите внешний ID. Если он уникален только внутри источника,
                  поставьте ID источника перед двоеточием.
                </Text>
                {form.values.external_keys.map((entry, index) => (
                  <Stack
                    gap="sm"
                    className={styles.entry}
                    key={form.key(`external_keys.${index}`)}
                    mt="md"
                  >
                    <div className={styles.row}>
                      <TextInput
                        className={styles.rowField}
                        label={`Внешний ключ ${index + 1}`}
                        placeholder="Например, 84721"
                        withAsterisk
                        {...form.getInputProps(`external_keys.${index}.key`)}
                      />
                      <TextInput
                        className={styles.rowField}
                        label={`URL внешнего ресурса ${index + 1}`}
                        {...form.getInputProps(`external_keys.${index}.url`)}
                        value={entry.url ?? ''}
                        onChange={(event) =>
                          form.setFieldValue(
                            `external_keys.${index}.url`,
                            event.currentTarget.value || null,
                          )
                        }
                      />
                    </div>
                    <Button
                      variant="default"
                      onClick={() =>
                        form.removeListItem('external_keys', index)
                      }
                      style={{ alignSelf: 'start' }}
                    >
                      Удалить внешний ключ {index + 1}
                    </Button>
                  </Stack>
                ))}
              </div>
            </>
          )}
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
          {detailsOnly && archive}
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
          onExitTransitionEnd={() => {
            returnFocus();
            drawer.onClose();
          }}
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
              <Drawer.Title>
                {relationsOnly
                  ? 'Редактирование связей'
                  : 'Редактирование кластера'}
              </Drawer.Title>
              {!busy && <Drawer.CloseButton aria-label="Закрыть редактор" />}
            </Drawer.Header>
            <Drawer.Body>{editorForm}</Drawer.Body>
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
          account
            ? entityLabels[type]
            : `Создать: ${entityLabels[type].toLowerCase()}`
        }
        description={
          type === 'Team'
            ? 'Команда технической ответственности'
            : 'Объект production-каталога'
        }
      >
        <Group>
          {account && (
            <Button
              component={Link}
              href={`${base}/${account.slug}`}
              variant="default"
            >
              К просмотру
            </Button>
          )}
        </Group>
      </PageHeader>
      <div className={ui.surfaceStack}>
        {account && (
          <section className={ui.card}>
            <Group justify="space-between" align="start">
              <div>
                <Title order={2} className={styles.name}>
                  {account.name}
                </Title>
                <Text size="sm" c="dimmed" className={styles.name}>
                  UUID: {account.id} · версия {account.revision}
                </Text>
              </div>
              <Badge color="gray">
                {account.archived_at ? 'В архиве' : entityLabels[type]}
              </Badge>
            </Group>
          </section>
        )}
        <section className={ui.card}>{editorForm}</section>
        {archive}
      </div>
      {confirmation}
    </div>
  );
}
