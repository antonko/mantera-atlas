'use client';

import {
  Alert,
  Anchor,
  Badge,
  Button,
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
  type Entity,
  entityFieldsSchemas,
  entityLabels,
  entityPaths,
  hostFieldsSchema,
  type ObjectType,
  teamFieldsSchema,
} from '@/server/domain/catalog-schema';
import {
  accountFieldsSchema,
  bindingKinds,
  type DomainErrorBody,
  safeUrlSchema,
  systems,
} from '@/server/domain/cloud-account-schema';
import { PageHeader } from '../ui/page-header';
import ui from '../ui/ui.module.css';
import styles from './accounts.module.css';
import { AccountHistory, SnapshotDiff } from './history';
import {
  criticalityLabels,
  lifecycleLabels,
  options,
  providerLabels,
} from './labels';

const editorSchema = accountFieldsSchema
  .extend(hostFieldsSchema.shape)
  .extend(teamFieldsSchema.pick({ contact: true }).shape);
type EditorFields = z.infer<typeof editorSchema>;
function fields(account: Entity | null): EditorFields {
  const withoutName = editorSchema.omit({ name: true });
  return {
    ...withoutName.parse({
      provider: 'yandex-cloud',
      ...Object.fromEntries(
        Object.entries(account ?? {}).filter(
          ([key]) => key in withoutName.shape,
        ),
      ),
      external_bindings:
        account?.external_bindings.map(({ id: _id, ...binding }) => binding) ??
        [],
    }),
    name: account?.name ?? '',
  };
}

function editable(type: ObjectType, values: EditorFields) {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([key]) => key in entityFieldsSchemas[type].shape,
    ),
  );
}
export function AccountEditor({
  initial,
  type = 'CloudAccount',
  choices = [],
  relations,
}: {
  initial: Entity | null;
  type?: ObjectType;
  choices?: RelationOptions;
  relations?: Relations;
}) {
  const base = entityPaths[type];
  const router = useRouter();
  const [account, setAccount] = useState(initial);
  const [currentRelations, setRelations] = useState(relations);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<DomainErrorBody | null>(null);
  const [success, setSuccess] = useState('');
  const noticeRef = useRef<string | null>(null);
  const [comment, setComment] = useState('');
  const [confirm, setConfirm] = useState<{
    action: 'archive' | 'restore' | 'revert' | 'discard' | 'reload' | 'leave';
    target?: number;
    href?: string;
    navigationKey?: string;
  } | null>(null);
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
  const dirty = form.isDirty() || comment.length > 0;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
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
    document.addEventListener('click', click, true);
    navigation?.addEventListener('navigate', navigate);
    return () => {
      window.removeEventListener('atlas:navigate', requestedNavigation);
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
      navigation?.removeEventListener('navigate', navigate);
    };
  }, []);
  function failure(value: DomainErrorBody) {
    setError(value);
    if (value.issues)
      form.setErrors(
        Object.fromEntries(
          value.issues.map((issue) => [issue.path.join('.'), issue.message]),
        ),
      );
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          'input[data-error], textarea[data-error], [data-error] input, [data-error] textarea',
        )
        ?.focus(),
    );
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
    if (!confirm)
      noticeRef.current = notifications.show({
        color: 'green',
        title: message,
        message: `${saved.name} · версия ${saved.revision}`,
      });
    if (showDetails) {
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
        ...(confirm.action === 'revert'
          ? { target_revision: confirm.target }
          : {}),
      });
      if (result.ok) {
        accepted(result.value, 'Изменение сохранено');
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
          external_bindings: form.values.external_bindings.map(
            (binding, index) => ({
              ...binding,
              id: account.external_bindings[index]?.id ?? account.id,
            }),
          ),
        }
      : null;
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
        <section className={ui.card}>
          <form
            onSubmit={form.onSubmit(save, () => {
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLElement>(
                    'input[data-error], textarea[data-error], [data-error] input, [data-error] textarea',
                  )
                  ?.focus(),
              );
            })}
            noValidate
          >
            <fieldset
              disabled={busy}
              style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
            >
              <Stack gap="lg">
                <Title order={3}>Основные сведения</Title>
                <div className={styles.fields}>
                  <TextInput
                    label="Название"
                    withAsterisk
                    maxLength={200}
                    {...form.getInputProps('name')}
                  />
                  {type === 'CloudAccount' && (
                    <>
                      <Select
                        label="Площадка"
                        withAsterisk
                        data={options(providerLabels)}
                        allowDeselect={false}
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
                      <Select
                        label="Критичность"
                        data={options(criticalityLabels)}
                        clearable
                        placeholder="Не указана"
                        {...form.getInputProps('criticality')}
                      />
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
                    </>
                  )}
                  {type !== 'Team' &&
                    (
                      [
                        'owner_team_id',
                        'operator_team_id',
                        ...(type === 'Host' ? ['cloud_account_id'] : []),
                      ] as const
                    ).map((column) => {
                      const key = column as
                        | 'owner_team_id'
                        | 'operator_team_id'
                        | 'cloud_account_id';
                      return (
                        <Select
                          key={key}
                          label={
                            key === 'owner_team_id'
                              ? 'Команда-владелец (собственная)'
                              : key === 'operator_team_id'
                                ? 'Эксплуатирующая команда (собственная)'
                                : 'Облачный аккаунт'
                          }
                          placeholder="Не указан"
                          searchable
                          clearable
                          data={choices
                            .filter(
                              (choice) =>
                                choice.object_type ===
                                  (key === 'cloud_account_id'
                                    ? 'CloudAccount'
                                    : 'Team') &&
                                (!choice.archived_at ||
                                  choice.id === form.values[key]),
                            )
                            .map((choice) => ({
                              value: choice.id,
                              label:
                                choice.name +
                                (choice.archived_at ? ' (в архиве)' : ''),
                            }))}
                          {...form.getInputProps(key)}
                        />
                      );
                    })}
                  <TagsInput
                    label="Теги"
                    description="До 20, латиница, цифры и дефис. Пробелы по краям убираются. Enter добавляет тег."
                    maxTags={20}
                    {...form.getInputProps('tags')}
                    error={
                      form.errors.tags ??
                      Object.entries(form.errors).find(([path]) =>
                        path.startsWith('tags.'),
                      )?.[1]
                    }
                  />
                </div>
                {type === 'Host' && (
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
                      <Group key={form.key(`stack.${index}`)} align="end">
                        <TextInput
                          label={`Компонент ${index + 1}`}
                          {...form.getInputProps(`stack.${index}.name`)}
                        />
                        <TextInput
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
                      </Group>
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
                    Документация, консоли и адреса staging; только http/https
                    без логина и пароля.
                  </Text>
                  {form.values.links.map((_link, index) => (
                    <div
                      key={form.key(`links.${index}`)}
                      className={`${styles.row} ${styles.entry}`}
                    >
                      <TextInput
                        label={`Название ссылки ${index + 1}`}
                        {...form.getInputProps(`links.${index}.title`)}
                      />
                      <TextInput
                        label={`URL ссылки ${index + 1}`}
                        {...form.getInputProps(`links.${index}.url`)}
                      />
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
                      <Button
                        variant="default"
                        onClick={() => form.removeListItem('links', index)}
                        aria-label={`Удалить ссылку ${index + 1}`}
                      >
                        Удалить
                      </Button>
                    </div>
                  ))}
                </div>
                {type !== 'Team' && (
                  <div>
                    <Group justify="space-between">
                      <Title order={3}>Внешние привязки</Title>
                      <Button
                        variant="default"
                        size="sm"
                        disabled={form.values.external_bindings.length >= 50}
                        onClick={() =>
                          form.insertListItem('external_bindings', {
                            system:
                              type === 'CloudAccount'
                                ? form.values.provider
                                : 'other',
                            kind: null,
                            scope: null,
                            external_id: '',
                            url: null,
                          })
                        }
                      >
                        Добавить привязку
                      </Button>
                    </Group>
                    <Text size="sm" c="dimmed" mt="xs">
                      Production-объекты внешних систем: идентичность, область и
                      ссылка.
                    </Text>
                    {form.values.external_bindings.map((_binding, index) => (
                      <Stack
                        gap="sm"
                        className={styles.entry}
                        key={form.key(`external_bindings.${index}`)}
                        mt="md"
                      >
                        <div className={styles.fields}>
                          <Select
                            label={`Система привязки ${index + 1}`}
                            data={[...systems]}
                            allowDeselect={false}
                            {...form.getInputProps(
                              `external_bindings.${index}.system`,
                            )}
                          />
                          <Select
                            label={`Вид привязки ${index + 1}`}
                            data={[...bindingKinds]}
                            clearable
                            {...form.getInputProps(
                              `external_bindings.${index}.kind`,
                            )}
                          />
                          <TextInput
                            label={`Scope привязки ${index + 1}`}
                            description="Kubernetes: кластер/namespace; Argo CD: инстанс"
                            value={
                              form.values.external_bindings[index].scope ?? ''
                            }
                            onChange={(event) =>
                              form.setFieldValue(
                                `external_bindings.${index}.scope`,
                                event.currentTarget.value || null,
                              )
                            }
                            error={
                              form.errors[`external_bindings.${index}.scope`]
                            }
                          />
                          <TextInput
                            label={`Внешний ID ${index + 1}`}
                            withAsterisk
                            {...form.getInputProps(
                              `external_bindings.${index}.external_id`,
                            )}
                          />
                          <TextInput
                            label={`URL привязки ${index + 1}`}
                            value={
                              form.values.external_bindings[index].url ?? ''
                            }
                            onChange={(event) =>
                              form.setFieldValue(
                                `external_bindings.${index}.url`,
                                event.currentTarget.value || null,
                              )
                            }
                            error={
                              form.errors[`external_bindings.${index}.url`]
                            }
                          />
                        </div>
                        {safeUrlSchema.safeParse(
                          form.values.external_bindings[index].url,
                        ).success && (
                          <Anchor
                            href={
                              form.values.external_bindings[index].url ??
                              undefined
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            size="sm"
                          >
                            Открыть внешний объект {index + 1}
                          </Anchor>
                        )}
                        <Button
                          variant="default"
                          onClick={() =>
                            form.removeListItem('external_bindings', index)
                          }
                          style={{ alignSelf: 'start' }}
                        >
                          Удалить привязку {index + 1}
                        </Button>
                      </Stack>
                    ))}
                  </div>
                )}
                <Textarea
                  label="Комментарий к изменению"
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
                            Ваш черновик сохранён в форме. Слева — актуальная
                            версия, справа — ваш черновик.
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
                <div className={styles.savebar}>
                  <Text size="sm" role="status">
                    {busy
                      ? 'Сохраняем…'
                      : dirty
                        ? 'Есть несохранённые изменения'
                        : account
                          ? 'Все изменения сохранены'
                          : 'Заполните обязательные поля'}
                  </Text>
                  <Group>
                    <Button
                      variant="default"
                      disabled={!dirty}
                      onClick={() => setConfirm({ action: 'discard' })}
                    >
                      Отменить правки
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
              </Stack>
            </fieldset>
          </form>
        </section>
        {account && (
          <>
            <section className={ui.card}>
              <Group justify="space-between">
                <div>
                  <Title order={3}>Архив</Title>
                  <Text size="sm" c="dimmed">
                    Архивация сохраняет объект, связи, привязки и историю.
                  </Text>
                </div>
                <Button
                  variant="default"
                  disabled={busy}
                  onClick={requestArchive}
                >
                  {account.archived_at ? 'Вернуть из архива' : 'Архивировать'}
                </Button>
              </Group>
            </section>
            <section className={ui.card}>
              <Title order={3} mb="md">
                История объекта
              </Title>
              <AccountHistory
                id={account.id}
                type={type}
                revision={account.revision}
                onRevert={(target) => setConfirm({ action: 'revert', target })}
              />
            </section>
          </>
        )}
      </div>
      <Modal
        opened={Boolean(confirm)}
        onClose={() => {
          if (!busy) setConfirm(null);
        }}
        title={
          confirm?.action === 'leave'
            ? 'Покинуть страницу?'
            : confirm?.action === 'discard'
              ? 'Отменить несохранённые правки?'
              : confirm?.action === 'reload'
                ? 'Загрузить актуальную версию?'
                : confirm?.action === 'revert'
                  ? `Откатить к версии ${confirm.target}?`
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
            {confirm && ['discard', 'reload', 'leave'].includes(confirm.action)
              ? 'Несохранённые изменения будут потеряны. Можно отменить действие и вернуться к черновику.'
              : confirm?.action === 'revert'
                ? 'Поля и внешние привязки будут восстановлены из выбранной версии. История сохранится.'
                : 'Данные и существующие связи останутся в каталоге и истории.'}
          </Text>
          {confirm?.action === 'archive' && currentRelations && (
            <RelationsList data={currentRelations} incomingOnly />
          )}
          {dirty && (
            <Alert color="yellow">
              Есть несохранённые правки. После операции они будут заменены
              сохранёнными данными.
            </Alert>
          )}
          <Group justify="end">
            <Button
              variant="default"
              disabled={busy}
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
    </div>
  );
}
