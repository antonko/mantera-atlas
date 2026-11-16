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
import { accountOperation, saveAccount } from '@/app/infrastructure/actions';
import {
  type AccountFields,
  accountFieldsSchema,
  bindingKinds,
  type CloudAccount,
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

function fields(account: CloudAccount | null): AccountFields {
  return account
    ? {
        name: account.name,
        slug: account.slug,
        description: account.description,
        provider: account.provider,
        account_identifier: account.account_identifier,
        billing_entity: account.billing_entity,
        lifecycle: account.lifecycle,
        criticality: account.criticality,
        tags: account.tags,
        links: account.links,
        external_bindings: account.external_bindings.map(
          ({ id: _id, ...binding }) => binding,
        ),
      }
    : {
        name: '',
        slug: undefined,
        description: null,
        provider: 'yandex-cloud',
        account_identifier: null,
        billing_entity: null,
        lifecycle: 'active',
        criticality: null,
        tags: [],
        links: [],
        external_bindings: [],
      };
}
export function AccountEditor({ initial }: { initial: CloudAccount | null }) {
  const router = useRouter();
  const [account, setAccount] = useState(initial);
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
  const form = useForm<AccountFields>({
    initialValues: fields(initial),
    validate: schemaResolver(accountFieldsSchema, { sync: true }),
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
  function accepted(saved: CloudAccount, message: string, showDetails = false) {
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
      router.replace(`/infrastructure/${saved.slug}`);
      router.refresh();
    } else if (account && account.slug !== saved.slug) {
      router.replace(`/infrastructure/${saved.slug}/edit`);
    }
  }
  async function save(values: AccountFields) {
    setBusy(true);
    setError(null);
    setSuccess('');
    try {
      const result = await saveAccount(account?.id ?? null, {
        ...values,
        comment: comment || null,
        ...(account ? { expected_revision: account.revision } : {}),
      });
      if (result.ok) {
        accepted(result.value, 'Аккаунт сохранён', true);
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
          .finished?.catch(() =>
            router.push(confirm.href ?? '/infrastructure'),
          );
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
      const result = await accountOperation(account.id, confirm.action, {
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
        title={account ? 'Облачный аккаунт' : 'Новый аккаунт'}
        description="Аккаунт production-площадки. Пароли, токены и ключи здесь не хранятся."
      >
        <Group>
          {account && (
            <Button
              component={Link}
              href={`/infrastructure/${account.slug}`}
              variant="default"
            >
              К просмотру
            </Button>
          )}
        </Group>
      </PageHeader>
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
              {account.archived_at
                ? 'В архиве'
                : providerLabels[account.provider]}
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
              <div>
                <Group justify="space-between">
                  <Title order={3}>Внешние привязки</Title>
                  <Button
                    variant="default"
                    size="sm"
                    disabled={form.values.external_bindings.length >= 50}
                    onClick={() =>
                      form.insertListItem('external_bindings', {
                        system: form.values.provider,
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
                  Production-объекты внешних систем. Для YC укажите cloud, для
                  Selectel — account.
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
                        value={form.values.external_bindings[index].scope ?? ''}
                        onChange={(event) =>
                          form.setFieldValue(
                            `external_bindings.${index}.scope`,
                            event.currentTarget.value || null,
                          )
                        }
                        error={form.errors[`external_bindings.${index}.scope`]}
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
                        value={form.values.external_bindings[index].url ?? ''}
                        onChange={(event) =>
                          form.setFieldValue(
                            `external_bindings.${index}.url`,
                            event.currentTarget.value || null,
                          )
                        }
                        error={form.errors[`external_bindings.${index}.url`]}
                      />
                    </div>
                    {safeUrlSchema.safeParse(
                      form.values.external_bindings[index].url,
                    ).success && (
                      <Anchor
                        href={
                          form.values.external_bindings[index].url ?? undefined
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
              <Text size="sm" c="dimmed">
                Ответственные команды и размещённые ресурсы появятся в следующих
                срезах каталога.
              </Text>
              <Textarea
                label="Комментарий к изменению"
                value={comment}
                onChange={(event) => setComment(event.currentTarget.value)}
                maxLength={2000}
                autosize
                minRows={2}
              />
              {error && (
                <Alert color="red" title="Изменения не сохранены" role="alert">
                  <Stack gap="sm">
                    <Text size="sm">{error.message}</Text>
                    {error.existing && (
                      <Link href={`/infrastructure/${error.existing.slug}`}>
                        Открыть аккаунт {error.existing.slug}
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
                          fields={[
                            'name',
                            'slug',
                            'provider',
                            'description',
                            'lifecycle',
                            'criticality',
                            'tags',
                            'links',
                            'external_bindings',
                          ].filter(
                            (field) =>
                              JSON.stringify(
                                error.current?.[field as keyof CloudAccount],
                              ) !==
                              JSON.stringify(
                                draft[field as keyof CloudAccount],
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
                        : 'Заполните название и площадку'}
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
                  Архивация сохраняет аккаунт, привязки и историю.
                </Text>
              </div>
              <Button
                variant="default"
                disabled={busy}
                onClick={() =>
                  setConfirm({
                    action: account.archived_at ? 'restore' : 'archive',
                  })
                }
              >
                {account.archived_at ? 'Вернуть из архива' : 'Архивировать'}
              </Button>
            </Group>
          </section>
          <section className={ui.card}>
            <Title order={3} mb="md">
              История аккаунта
            </Title>
            <AccountHistory
              id={account.id}
              revision={account.revision}
              onRevert={(target) => setConfirm({ action: 'revert', target })}
            />
          </section>
        </>
      )}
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
                    ? 'Архивировать аккаунт?'
                    : 'Вернуть аккаунт из архива?'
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
                : 'Данные останутся в каталоге и истории. Входящих связей в текущем срезе нет.'}
          </Text>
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
