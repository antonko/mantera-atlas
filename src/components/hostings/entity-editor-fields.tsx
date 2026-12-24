import {
  Button,
  Checkbox,
  Group,
  MultiSelect,
  Select,
  Stack,
  TagsInput,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { createFormContext } from '@mantine/form';
import { type ReactNode, useEffect, useRef } from 'react';
import type { z } from 'zod';
import type { RelationOptions } from '@/server/domain/catalog';
import {
  dataResourceFieldsSchema,
  type Entity,
  entityFieldsSchemas,
  hostFieldsSchema,
  kubernetesClusterFieldsSchema,
  type ObjectType,
  organizationLabels,
  placementFields,
  placementTargets,
  productFieldsSchema,
  repositoryFieldsSchema,
  serviceFieldsSchema,
  serviceRelationFields,
  serviceRelations,
  teamFieldsSchema,
} from '@/server/domain/catalog-schema';
import {
  externalKeyLimit,
  hostingFieldsSchema,
  safeUrlSchema,
} from '@/server/domain/hosting-schema';
import styles from './hostings.module.css';
import {
  clusterManagementLabels,
  criticalityLabels,
  dataResourceKindLabels,
  hostingKindLabels,
  lifecycleLabels,
  options,
  repositoryKindLabels,
  runtimeLabels,
  serviceKindLabels,
  serviceLinkFields,
  serviceWebExposureLabels,
  showsExternalKeys,
} from './labels';

const editorSchema = hostingFieldsSchema
  .extend(serviceFieldsSchema.shape)
  .extend(hostFieldsSchema.shape)
  .extend(productFieldsSchema.pick({ customer_organization_id: true }).shape)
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
      .or(serviceFieldsSchema.shape.kind)
      .default(null),
  });
export type EditorFields = z.infer<typeof editorSchema>;
const fieldsWithoutRequired = editorSchema.omit({ name: true, provider: true });

export function editorFields(entity: Entity | null): EditorFields {
  return {
    ...fieldsWithoutRequired.parse({
      ...Object.fromEntries(
        Object.entries(entity ?? {}).filter(
          ([key]) => key in fieldsWithoutRequired.shape,
        ),
      ),
    }),
    name: entity?.name ?? '',
    url: entity && 'url' in entity ? entity.url : '',
    provider: entity && 'provider' in entity ? entity.provider : '',
  };
}

export function editable(type: ObjectType, values: EditorFields) {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([key]) =>
        key in entityFieldsSchemas[type].shape &&
        (key !== 'external_keys' || showsExternalKeys(type)),
    ),
  );
}

export const [EditorFormProvider, useEditorFormContext, useEditorForm] =
  createFormContext<EditorFields>();

export function EntityDetailsFields({
  type,
  existing = false,
  autoFocus = false,
  children,
}: {
  type: ObjectType;
  existing?: boolean;
  autoFocus?: boolean;
  children?: ReactNode;
}) {
  const form = useEditorFormContext();
  const schemaFields = entityFieldsSchemas[type].shape;
  return (
    <>
      <div className={styles.editorGrid}>
        <TextInput
          label="Название"
          data-autofocus={autoFocus || undefined}
          withAsterisk
          maxLength={200}
          {...form.getInputProps('name')}
        />
        {type === 'Hosting' && (
          <>
            <Select
              label="Тип площадки"
              withAsterisk
              allowDeselect={false}
              data={options(hostingKindLabels)}
              {...form.getInputProps('hosting_kind')}
            />
            <TextInput
              label="Провайдер или инфраструктура"
              withAsterisk
              maxLength={200}
              {...form.getInputProps('provider')}
            />
            <TextInput
              label="Идентификатор площадки"
              maxLength={500}
              value={form.values.hosting_identifier ?? ''}
              onChange={(event) =>
                form.setFieldValue(
                  'hosting_identifier',
                  event.currentTarget.value || null,
                )
              }
              error={form.errors.hosting_identifier}
            />
          </>
        )}
        <TextInput
          label={type === 'Environment' ? 'Код окружения' : 'Slug'}
          readOnly={existing && type === 'Environment'}
          description={
            existing && type === 'Environment'
              ? 'Постоянный код используется в связях и ссылках.'
              : existing
                ? 'Меняется только явно. Старый адрес перестанет работать.'
                : 'Если оставить пустым, получим из названия.'
          }
          value={form.values.slug ?? ''}
          onChange={(event) =>
            form.setFieldValue('slug', event.currentTarget.value || undefined)
          }
          error={form.errors.slug}
          maxLength={100}
        />
        {'lifecycle' in schemaFields && (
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
              form.setFieldValue('contact', event.currentTarget.value || null)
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
        {type === 'Service' && (
          <>
            <Select
              label="Вид сервиса"
              placeholder="Не указан"
              data={options(serviceKindLabels)}
              clearable
              clearButtonProps={{ 'aria-label': 'Очистить вид сервиса' }}
              {...form.getInputProps('kind')}
            />
            <Select
              label="Веб-доступ"
              placeholder="Не указан"
              data={options(serviceWebExposureLabels)}
              clearable
              clearButtonProps={{ 'aria-label': 'Очистить веб-доступ' }}
              {...form.getInputProps('web_exposure')}
            />
            {serviceLinkFields.map(([field, label]) => (
              <TextInput
                key={field}
                label={label}
                inputMode="url"
                maxLength={2000}
                {...form.getInputProps(field)}
                value={form.values[field] ?? ''}
                onChange={(event) =>
                  form.setFieldValue(field, event.currentTarget.value || null)
                }
              />
            ))}
          </>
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
        {'hosting_scope' in schemaFields && (
          <TextInput
            label="Папка / проект / сеть"
            maxLength={2000}
            value={form.values.hosting_scope ?? ''}
            onChange={(event) =>
              form.setFieldValue(
                'hosting_scope',
                event.currentTarget.value || null,
              )
            }
            error={form.errors.hosting_scope}
          />
        )}
        {children}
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
          {form.errors.stack && (
            <Text size="sm" c="red">
              {form.errors.stack}
            </Text>
          )}
          {form.values.stack.map((_, index) => (
            <div key={form.key(`stack.${index}`)} className={styles.row}>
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
          form.setFieldValue('description', event.currentTarget.value || null)
        }
        error={form.errors.description}
      />
      <Stack gap="sm">
        <Checkbox
          label="Требует внимания"
          {...form.getInputProps('needs_attention', { type: 'checkbox' })}
        />
        {form.values.needs_attention && (
          <Textarea
            label="Что нужно проверить или актуализировать"
            autosize
            minRows={2}
            maxLength={2000}
            value={form.values.attention_note ?? ''}
            onChange={(event) =>
              form.setFieldValue(
                'attention_note',
                event.currentTarget.value || null,
              )
            }
            error={form.errors.attention_note}
          />
        )}
      </Stack>
      {type !== 'Environment' && (
        <LinkFields
          field={type === 'Service' ? 'environment_links' : 'links'}
        />
      )}
      {showsExternalKeys(type) && (
        <div className={styles.externalKeys}>
          <Group justify="space-between">
            <Title order={3}>Внешние ключи</Title>
            <Button
              variant="default"
              size="sm"
              disabled={form.values.external_keys.length >= externalKeyLimit}
              onClick={() =>
                form.insertListItem('external_keys', {
                  ...(type === 'Service' && {
                    environment: form.values.environment,
                  }),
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
          {type === 'Service' && (
            <Text size="sm" c="dimmed">
              {`Ключей во всех окружениях: ${form.values.external_keys.length} из ${externalKeyLimit}.`}
              {form.values.external_keys.length >= externalKeyLimit &&
                ' Лимит исчерпан. Чтобы добавить ключ, удалите один из существующих.'}
            </Text>
          )}
          {form.values.external_keys
            .map((entry, index) => ({ entry, index }))
            .filter(
              ({ entry }) =>
                !entry.environment ||
                entry.environment === form.values.environment,
            )
            .map(({ entry, index }, position) => (
              <div
                className={`${styles.row} ${styles.entry}`}
                key={form.key(`external_keys.${index}`)}
              >
                <TextInput
                  className={styles.rowField}
                  label={`Внешний ключ ${position + 1}`}
                  placeholder="Например, 84721"
                  withAsterisk
                  {...form.getInputProps(`external_keys.${index}.key`)}
                />
                <TextInput
                  className={styles.rowField}
                  label={`URL внешнего ресурса ${position + 1}`}
                  {...form.getInputProps(`external_keys.${index}.url`)}
                  value={entry.url ?? ''}
                  onChange={(event) =>
                    form.setFieldValue(
                      `external_keys.${index}.url`,
                      event.currentTarget.value || null,
                    )
                  }
                />
                <Button
                  variant="default"
                  onClick={() => form.removeListItem('external_keys', index)}
                  aria-label={`Удалить внешний ключ ${position + 1}`}
                >
                  Удалить
                </Button>
              </div>
            ))}
        </div>
      )}
    </>
  );
}

export function EntityRelationFields({
  type,
  choices,
  configurationOnly,
  objectId,
  autoFocus = false,
}: {
  type: ObjectType;
  choices: RelationOptions;
  configurationOnly?: boolean;
  objectId?: string;
  autoFocus?: boolean;
}) {
  const form = useEditorFormContext();
  const firstInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = firstInput.current;
    const active = document.activeElement;
    // После загрузки заменяем фокус с кнопки закрытия или исчезнувшей кнопки повтора.
    if (
      autoFocus &&
      input &&
      (active === document.body ||
        (active?.matches('.mantine-Drawer-close') &&
          active.closest('[role="dialog"]') ===
            input.closest('[role="dialog"]')))
    ) {
      input.focus();
    }
  }, [autoFocus]);
  const schemaFields = entityFieldsSchemas[type].shape;
  const relationChoices = (target: ObjectType) =>
    choices
      .filter(
        (choice) =>
          choice.object_type === target &&
          choice.id !== objectId &&
          !choice.archived_at,
      )
      .map((choice) => ({
        value: target === 'Environment' ? choice.slug : choice.id,
        label: `${choice.name} · ${choice.slug}`,
      }));
  if (configurationOnly)
    return (
      <>
        <Text size="sm" c="dimmed">
          Продукт, команда и репозитории остаются общими для сервиса.
        </Text>
        <ServiceRelationFields
          choicesFor={relationChoices}
          choices={choices}
          configurationOnly
        />
      </>
    );
  return (
    <>
      {'owner_team_id' in schemaFields && (
        <Select
          ref={firstInput}
          label="Команда-владелец (собственная)"
          data-autofocus={autoFocus || undefined}
          description={
            type === 'Service'
              ? 'Без собственной команды сервис наследует владельца от продукта.'
              : autoFocus && 'hosting_id' in schemaFields
                ? 'Без собственной команды владелец наследуется при размещении на площадке.'
                : undefined
          }
          placeholder="Не указана"
          searchable
          openOnFocus={!autoFocus}
          clearable
          clearButtonProps={{ 'aria-label': 'Очистить команду' }}
          data={relationChoices('Team')}
          {...form.getInputProps('owner_team_id')}
        />
      )}
      {'organization_id' in schemaFields && (
        <Select
          ref={type === 'Team' ? firstInput : undefined}
          label={organizationLabels[type]}
          placeholder="Выберите организацию"
          data-autofocus={autoFocus && type === 'Team' ? true : undefined}
          searchable
          openOnFocus={!autoFocus}
          clearable
          clearButtonProps={{ 'aria-label': 'Очистить организацию' }}
          nothingFoundMessage="Организации не найдены"
          data={relationChoices('Organization')}
          {...form.getInputProps('organization_id')}
        />
      )}
      {type === 'Product' && (
        <Select
          label={organizationLabels.Product}
          placeholder="Не указана"
          searchable
          clearable
          clearButtonProps={{ 'aria-label': 'Очистить организацию-заказчика' }}
          data={relationChoices('Organization')}
          {...form.getInputProps('customer_organization_id')}
        />
      )}
      {type === 'Service' && (
        <>
          {!objectId && (
            <Select
              label="Окружение"
              searchable
              allowDeselect={false}
              data={relationChoices('Environment')}
              {...form.getInputProps('environment')}
              onChange={(code) => {
                if (code)
                  form.setValues({
                    environment: code,
                    external_keys: form.values.external_keys.map((k) => ({
                      ...k,
                      environment: code,
                    })),
                  });
              }}
            />
          )}
          <Select
            label="Продукт"
            placeholder="Не указан"
            searchable
            clearable
            clearButtonProps={{ 'aria-label': 'Очистить продукт' }}
            data={relationChoices('Product')}
            {...form.getInputProps('product_id')}
          />
          <ServiceRelationFields
            choicesFor={relationChoices}
            choices={choices}
          />
        </>
      )}
      {type === 'DataResource' ? (
        <Select
          label="Место размещения"
          placeholder="Выберите площадку, сервер или кластер"
          searchable
          clearable
          clearButtonProps={{ 'aria-label': 'Очистить размещение' }}
          nothingFoundMessage="Площадки не найдены"
          data={placementFields.map((field) => ({
            group: {
              hosting_id: 'Площадки',
              host_id: 'Серверы',
              kubernetes_cluster_id: 'Kubernetes-кластеры',
            }[field],
            items: relationChoices(placementTargets[field]),
          }))}
          value={
            form.values.hosting_id ??
            form.values.host_id ??
            form.values.kubernetes_cluster_id
          }
          error={
            form.errors.hosting_id ??
            form.errors.host_id ??
            form.errors.kubernetes_cluster_id
          }
          onChange={(id) => {
            const target = choices.find(
              (choice) => choice.id === id,
            )?.object_type;
            form.setValues({
              hosting_id: target === 'Hosting' ? id : null,
              host_id: target === 'Host' ? id : null,
              kubernetes_cluster_id: target === 'KubernetesCluster' ? id : null,
            });
          }}
        />
      ) : (
        'hosting_id' in schemaFields && (
          <Select
            label="Площадка"
            placeholder="Не указан"
            searchable
            openOnFocus={!autoFocus}
            clearable
            clearButtonProps={{
              'aria-label': 'Очистить площадку',
            }}
            data={relationChoices('Hosting')}
            {...form.getInputProps('hosting_id')}
          />
        )
      )}
    </>
  );
}

const serviceRelationLabels = {
  repositories: 'Репозитории',
  hosts: 'Серверы запуска',
  clusters: 'Kubernetes-кластеры запуска',
  data_resources: 'Ресурсы данных',
  integrations: 'Внешние системы',
  dependencies: 'Зависимости от сервисов',
};
const { kubernetes: _kubernetes, ...hostRuntimeLabels } = runtimeLabels;

function LinkFields({ field }: { field: 'links' | 'environment_links' }) {
  const form = useEditorFormContext();
  return (
    <div>
      <Group justify="space-between">
        <Title order={3}>Ссылки</Title>
        <Button
          variant="default"
          size="sm"
          disabled={form.values[field].length >= 50}
          onClick={() => form.insertListItem(field, { title: '', url: '' })}
        >
          Добавить ссылку
        </Button>
      </Group>
      <Text size="sm" c="dimmed" mt="xs">
        Документация, консоли и адреса приложений. Только http/https без логина
        и пароля.
      </Text>
      {form.values[field].map((_link, index) => (
        <div
          key={form.key(`${field}.${index}`)}
          className={`${styles.row} ${styles.entry}`}
        >
          <TextInput
            className={styles.rowField}
            label={`Название ссылки ${index + 1}`}
            {...form.getInputProps(`${field}.${index}.title`)}
          />
          <TextInput
            className={styles.rowField}
            label={`URL ссылки ${index + 1}`}
            {...form.getInputProps(`${field}.${index}.url`)}
          />
          <Button
            variant="default"
            onClick={() => form.removeListItem(field, index)}
            aria-label={`Удалить ссылку ${index + 1}`}
          >
            Удалить
          </Button>
        </div>
      ))}
    </div>
  );
}
function ServiceRelationFields({
  choices,
  configurationOnly,
  choicesFor,
}: {
  choices: RelationOptions;
  configurationOnly?: boolean;
  choicesFor: (target: ObjectType) => { value: string; label: string }[];
}) {
  const form = useEditorFormContext();
  const targets = new Map(
    choices
      .filter((x) => x.object_type === 'Service')
      .map((x) => [x.id, x.environments]),
  );
  const environments = choicesFor('Environment');
  return serviceRelationFields.map((field) => {
    if (configurationOnly && field === 'repositories') return null;
    const { target, key, attributes } = serviceRelations[field];
    const links = form.values[field] as Record<
      string,
      string | boolean | null
    >[];
    const ids = links.map((link) => String(link[key]));
    const data = choicesFor(target);
    const label = serviceRelationLabels[field];
    const linkError = ids.findIndex(
      (_, index) => form.errors[`${field}.${index}.${key}`],
    );
    return (
      <Stack key={field} gap="sm">
        <MultiSelect
          label={label}
          placeholder="Выберите объекты"
          searchable
          clearable
          clearButtonProps={{ 'aria-label': `Очистить поле «${label}»` }}
          nothingFoundMessage="Объекты не найдены"
          data={data}
          value={ids}
          error={
            form.errors[field] ?? form.errors[`${field}.${linkError}.${key}`]
          }
          onChange={(selected) => {
            const existing = new Map(
              links.map((link) => [String(link[key]), link]),
            );
            form.setFieldValue(
              field,
              editorSchema.shape[field].parse(
                selected.map((id) => existing.get(id) ?? { [key]: id }),
              ),
            );
            for (const path of Object.keys(form.errors)) {
              if (path.startsWith(`${field}.`)) form.clearFieldError(path);
            }
          }}
        />
        {attributes.length > 0 &&
          ids.map((id, index) => (
            <Stack key={id} gap="xs" className={styles.relationAttributes}>
              <Text size="sm" fw={500}>
                {data.find((choice) => choice.value === id)?.label ?? id}
              </Text>
              {field === 'dependencies' && (
                <Select
                  label="Окружение зависимости"
                  error={
                    !targets
                      .get(id)
                      ?.includes(
                        String(
                          links[index].target_environment ??
                            form.values.environment,
                        ),
                      )
                      ? 'Нет конфигурации в этом окружении. Выберите другую цель или окружение.'
                      : undefined
                  }
                  searchable
                  allowDeselect={false}
                  data={environments.filter((e) =>
                    targets.get(id)?.includes(e.value),
                  )}
                  value={String(
                    links[index].target_environment ?? form.values.environment,
                  )}
                  onChange={(v) =>
                    form.setFieldValue(
                      `dependencies.${index}.target_environment`,
                      v === form.values.environment
                        ? undefined
                        : (v ?? undefined),
                    )
                  }
                  description={
                    links[index].target_environment &&
                    links[index].target_environment !== form.values.environment
                      ? 'Связь с другим окружением'
                      : undefined
                  }
                />
              )}
              {attributes.map((attribute) => {
                const path = `${field}.${index}.${attribute}`;
                if (attribute === 'runtime')
                  return (
                    <Select
                      key={attribute}
                      label="Runtime"
                      clearable
                      clearButtonProps={{ 'aria-label': 'Очистить runtime' }}
                      placeholder="Не указан"
                      data={options(hostRuntimeLabels)}
                      {...form.getInputProps(path)}
                    />
                  );
                if (attribute === 'required')
                  return (
                    <Select
                      key={attribute}
                      label="Обязательность"
                      allowDeselect={false}
                      data={options({
                        unknown: 'Неизвестна',
                        true: 'Обязательная',
                        false: 'Необязательная',
                      })}
                      value={
                        links[index].required === null
                          ? 'unknown'
                          : String(links[index].required)
                      }
                      onChange={(value) =>
                        form.setFieldValue(
                          path,
                          value === 'unknown' ? null : value === 'true',
                        )
                      }
                    />
                  );
                return (
                  <TextInput
                    key={attribute}
                    label={attribute === 'purpose' ? 'Назначение' : 'Протокол'}
                    maxLength={attribute === 'purpose' ? 2000 : 200}
                    {...form.getInputProps(path)}
                    value={String(links[index][attribute] ?? '')}
                  />
                );
              })}
            </Stack>
          ))}
      </Stack>
    );
  });
}
