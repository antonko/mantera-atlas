import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { inTransaction } from '@/server/db/client';
import {
  editableFields,
  generatedSlug,
  readEntity,
  referenceTargets,
  tables,
  type WriteContext,
  writeObject,
} from './catalog';
import {
  configurations,
  createSchemas,
  type Entity,
  entityFieldsSchemas,
  type ObjectType,
  objectTypeSchema,
  selectEnvironment,
  serviceRelations,
} from './catalog-schema';
import { DomainError, publicError } from './errors';
import { slugSchema } from './hosting-schema';

export const creationOrder = [
  'Environment',
  'Organization',
  'Team',
  'Hosting',
  'Product',
  'Host',
  'KubernetesCluster',
  'Repository',
  'DataResource',
  'ExternalSystem',
  'Service',
] as const satisfies readonly ObjectType[];

export const desiredStateSchema = z.strictObject({
  objects: z
    .array(
      z.strictObject({
        object_type: objectTypeSchema,
        slug: slugSchema.optional(),
        fields: z.record(z.string(), z.unknown()).default({}),
      }),
    )
    .min(1)
    .max(200),
  comment: z.string().trim().max(2000).nullable().optional(),
});
export const applyChangesSchema = desiredStateSchema.extend({
  plan_id: z.string().regex(/^[0-9a-f]{64}$/, 'Некорректный plan_id'),
});

type DesiredObject = z.output<typeof desiredStateSchema>['objects'][number];
type Fields = Record<string, unknown>;
type Item = DesiredObject & { index: number; slug: string };

export function desiredSlug(object: DesiredObject) {
  return (
    object.slug ??
    (typeof object.fields.name === 'string'
      ? generatedSlug(object.fields.name)
      : null)
  );
}
const slugField = (column: string) => column.replace(/_id$/, '');
const isReference = (key: string): key is keyof typeof referenceTargets =>
  key in referenceTargets;
const isServiceRelation = (key: string): key is keyof typeof serviceRelations =>
  key in serviceRelations;
const shapeOf = (type: ObjectType) => entityFieldsSchemas[type].shape;

export function describeCatalog() {
  const types = Object.fromEntries(
    creationOrder.map((type) => {
      const fieldsSchema =
        type === 'Hosting'
          ? createSchemas.Hosting.omit({ comment: true })
          : entityFieldsSchemas[type];
      const schema = z.toJSONSchema(fieldsSchema, { io: 'input' }) as {
        properties: Record<string, Fields>;
        required?: string[];
      };
      const fields: Record<string, unknown> = {};
      const references: Record<string, string> = {};
      for (const [key, value] of Object.entries(schema.properties)) {
        if (isReference(key)) {
          const target = referenceTargets[key];
          fields[slugField(key)] = {
            type: ['string', 'null'],
            description: `slug ${target}`,
          };
          references[slugField(key)] = target;
        } else if (type === 'Service' && isServiceRelation(key)) {
          const { key: itemKey, target, role } = serviceRelations[key];
          const items = value.items as {
            properties: Fields;
            required: string[];
          };
          const { [itemKey]: _id, ...attributes } = items.properties;
          fields[key] = {
            ...value,
            items: {
              ...items,
              properties: {
                [slugField(itemKey)]: {
                  type: 'string',
                  description: `slug ${target}`,
                },
                ...attributes,
              },
              required: items.required.map(slugField),
            },
          };
          references[`${key}[].${slugField(itemKey)}`] = `${target} (${role})`;
        } else fields[key] = value;
      }
      return [type, { fields, required: schema.required ?? [], references }];
    }),
  );
  return {
    creation_order: creationOrder,
    desired_state: {
      rules: [
        'plan_changes принимает objects: [{ object_type, slug?, fields }] и ничего не записывает.',
        'Для Service поле environment задаёт код справочника Environment. Одна запись меняет одну конфигурацию. Для другой среды зависимости укажите target_environment явно.',
        'Объект ищется по object_type и slug; без slug он получается из name.',
        'Связи задаются slug цели в полях без суффикса _id; цель может создаваться в том же запросе.',
        'Указанные поля заменяют текущие, неуказанные сохраняются; списки связей сервиса и external_keys заменяются целиком.',
        'apply_changes принимает тот же запрос и plan_id и записывает всё одной транзакцией или ничего.',
        'Архивация, восстановление и откат — отдельными инструментами.',
      ],
    },
    types,
  };
}

async function orderItems(client: PoolClient, items: Item[]) {
  const rank = (type: ObjectType) =>
    creationOrder.indexOf(type as (typeof creationOrder)[number]);
  const sorted = items.toSorted(
    (a, b) => rank(a.object_type) - rank(b.object_type),
  );
  const services = sorted.filter((item) => item.object_type === 'Service');
  if (
    services.length < 2 ||
    !services.some((item) => Array.isArray(item.fields.dependencies))
  )
    return sorted;
  const { rows } = await client.query<{ slug: string; environments: string[] }>(
    "SELECT s.slug, array_agg(se.environment ORDER BY se.environment='production' DESC, se.environment) AS environments FROM services s JOIN service_environments se ON se.service_id=s.id WHERE s.slug=ANY($1::text[]) GROUP BY s.slug",
    [services.map((item) => item.slug)],
  );
  const existing = new Map(rows.map((row) => [row.slug, row.environments]));
  const environmentOf = ({ slug, fields }: Item) =>
    fields.environment ?? existing.get(slug)?.[0] ?? 'production';
  // Ждём только те конфигурации, которые должен создать этот пакет.
  const creating = new Map<string, string>();
  for (const item of services) {
    const { slug } = item;
    const environment = environmentOf(item);
    if (
      typeof environment === 'string' &&
      !existing.get(slug)?.includes(environment)
    )
      creating.set(slug, environment);
  }
  const dependencies = (item: Item) => {
    const source = environmentOf(item);
    return (
      Array.isArray(item.fields.dependencies) ? item.fields.dependencies : []
    ).flatMap((link) => {
      const slug = link?.depends_on_service;
      return typeof slug === 'string' &&
        slug !== item.slug &&
        creating.get(slug) === (link.target_environment ?? source)
        ? [slug]
        : [];
    });
  };
  const done = new Set<string>();
  const ordered: Item[] = [];
  let pending = services;
  // shortcut: O(n²) по сервисам запроса, достаточно для лимита 200 объектов.
  while (pending.length) {
    const ready = pending.filter((item) =>
      dependencies(item).every((slug) => done.has(slug)),
    );
    // Цикл: пишем остаток, неразрешённая связь станет ошибкой объекта.
    const next = ready.length ? ready : pending;
    for (const item of next) {
      ordered.push(item);
      done.add(item.slug);
    }
    pending = pending.filter((item) => !next.includes(item));
  }
  return [
    ...sorted.filter((item) => item.object_type !== 'Service'),
    ...ordered,
  ];
}

async function resolveReferences(
  client: PoolClient,
  type: ObjectType,
  fields: Fields,
) {
  const shape = shapeOf(type);
  const issues: { path: (string | number)[]; message: string }[] = [];
  const resolve = async (
    target: ObjectType,
    slug: unknown,
    path: (string | number)[],
  ) => {
    if (typeof slug !== 'string') {
      issues.push({ path, message: `Укажите slug ${target}` });
      return slug;
    }
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM ${tables[target]} WHERE slug=$1`,
      [slug],
    );
    if (!rows[0])
      issues.push({ path, message: `${target} со slug «${slug}» не найден` });
    return rows[0]?.id ?? slug;
  };
  const result: Fields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'remove_environment')
      throw new DomainError(400, {
        code: 'VALIDATION_ERROR',
        message: 'Для удаления конфигурации используйте update_service.',
      });
    const column = `${key}_id`;
    if (key === 'slug' || (isReference(key) && key in shape)) {
      issues.push({
        path: [key],
        message:
          key === 'slug'
            ? 'slug задаётся на уровне объекта'
            : `Укажите slug цели в поле ${slugField(key)}`,
      });
    } else if (isReference(column) && column in shape) {
      result[column] =
        value === null
          ? null
          : await resolve(referenceTargets[column], value, [key]);
    } else if (
      type === 'Service' &&
      isServiceRelation(key) &&
      Array.isArray(value)
    ) {
      const { key: itemKey, target } = serviceRelations[key];
      const name = slugField(itemKey);
      const links: unknown[] = [];
      for (const [index, link] of value.entries()) {
        if (link && typeof link === 'object' && itemKey in link)
          issues.push({
            path: [key, index, itemKey],
            message: `Укажите slug цели в поле ${name}`,
          });
        else if (link && typeof link === 'object' && name in link) {
          const { [name]: slug, ...attributes } = link as Fields;
          links.push({
            ...attributes,
            [itemKey]: await resolve(target, slug, [key, index, name]),
          });
        } else links.push(link);
      }
      result[key] = links;
    } else result[key] = value;
  }
  if (issues.length)
    throw new DomainError(400, {
      code: 'INVALID_RELATION',
      message: 'Проверьте связи и поля объекта',
      issues,
    });
  return result;
}

function toDesired(
  type: ObjectType,
  entity: Entity,
  slugs: Map<string, string>,
) {
  const result: Fields = {};
  for (const key of Object.keys(shapeOf(type))) {
    if (key === 'slug') continue;
    const value = (entity as Fields)[key];
    if (isReference(key))
      result[slugField(key)] =
        typeof value === 'string' ? (slugs.get(value) ?? value) : null;
    else if (type === 'Service' && isServiceRelation(key)) {
      const itemKey = serviceRelations[key].key;
      const name = slugField(itemKey);
      result[key] = (value as Fields[])
        .map(({ [itemKey]: id, ...attributes }) => ({
          [name]: slugs.get(String(id)) ?? id,
          ...attributes,
        }))
        .toSorted((a, b) => String(a[name]).localeCompare(String(b[name])));
    } else result[key] = value;
  }
  return result;
}

function referencedIds(type: ObjectType, entity: Entity) {
  return Object.keys(shapeOf(type)).flatMap((key) => {
    const value = (entity as Fields)[key];
    if (isReference(key)) return typeof value === 'string' ? [value] : [];
    if (type === 'Service' && isServiceRelation(key))
      return (value as Fields[]).map((link) =>
        String(link[serviceRelations[key].key]),
      );
    return [];
  });
}

const isEmpty = (value: unknown) =>
  value === null || (Array.isArray(value) && value.length === 0);

async function runDesiredState(
  client: PoolClient,
  input: z.output<typeof desiredStateSchema>,
  context: WriteContext,
  planId: string | null,
  transactionId: string,
) {
  const errors: {
    index: number;
    object_type: ObjectType;
    slug: string | null;
    error: ReturnType<typeof publicError>['error'];
  }[] = [];
  const fail = (object: DesiredObject, index: number, error: unknown) => {
    const failure = publicError(error);
    if (failure.status >= 500) throw error;
    errors.push({
      index,
      object_type: object.object_type,
      slug: object.slug ?? null,
      error: failure.error,
    });
  };
  const items: Item[] = [];
  const seen = new Set<string>();
  for (const [index, object] of input.objects.entries()) {
    try {
      const slug = desiredSlug(object);
      if (!slug)
        throw new DomainError(400, {
          code: 'SLUG_REQUIRED',
          message: 'Укажите slug или name',
          issues: [{ path: ['slug'], message: 'Укажите slug или name' }],
        });
      const identity = `${object.object_type}:${slug}`;
      if (seen.has(identity))
        throw new DomainError(400, {
          code: 'DUPLICATE_OBJECT',
          message: 'Объект повторяется в запросе',
        });
      seen.add(identity);
      items.push({ ...object, index, slug });
    } catch (error) {
      fail(object, index, error);
    }
  }
  const records: {
    item: Item;
    action: 'create' | 'update' | 'unchanged';
    addedEnvironment: boolean;
    before: Entity | null;
    after: Entity;
  }[] = [];
  await client.query('SAVEPOINT desired_state');
  for (const item of await orderItems(client, items)) {
    const type = item.object_type;
    try {
      const existing = await readEntity(client, type, item.slug, 'slug').catch(
        (error) => {
          if (error instanceof DomainError && error.status === 404) return null;
          throw error;
        },
      );
      if (existing?.archived_at)
        throw new DomainError(409, {
          code: 'ARCHIVED_OBJECT',
          message:
            'Объект с этим slug в архиве. Восстановите его отдельным инструментом.',
          existing: {
            id: existing.id,
            object_type: type,
            slug: existing.slug,
            archived_at: existing.archived_at,
          },
        });
      const fields = await resolveReferences(client, type, item.fields);
      const selected =
        existing &&
        'product_id' in existing &&
        typeof fields.environment === 'string'
          ? selectEnvironment(existing, slugSchema.parse(fields.environment))
          : existing;
      await client.query('SAVEPOINT desired_object');
      const { after, changed } = await writeObject(
        client,
        type,
        existing?.id ?? null,
        existing ? 'update' : 'create',
        existing
          ? {
              ...editableFields(type, selected ?? existing),
              ...fields,
              expected_revision: existing.revision,
              comment: input.comment,
            }
          : { ...fields, slug: item.slug, comment: input.comment },
        { ...context, transaction_id: transactionId },
      );
      const unchanged = existing !== null && changed.length === 0;
      await client.query(
        unchanged
          ? 'ROLLBACK TO SAVEPOINT desired_object'
          : 'RELEASE SAVEPOINT desired_object',
      );
      const saved = unchanged && existing ? existing : after;
      const added =
        existing &&
        'product_id' in existing &&
        selected &&
        'product_id' in selected &&
        !configurations(existing).some(
          (c) => c.environment === selected.environment,
        );
      records.push({
        item,
        action: unchanged ? 'unchanged' : existing ? 'update' : 'create',
        before: selected,
        after:
          'product_id' in saved && typeof fields.environment === 'string'
            ? selectEnvironment(saved, fields.environment)
            : saved,
        addedEnvironment: !!added,
      });
    } catch (error) {
      fail(item, item.index, error);
    }
  }
  const ids = records.flatMap(({ item, before, after }) => [
    ...(before ? referencedIds(item.object_type, before) : []),
    ...referencedIds(item.object_type, after),
  ]);
  const { rows } = await client.query<{ id: string; slug: string }>(
    'SELECT id, slug FROM catalog_objects WHERE id=ANY($1::uuid[])',
    [[...new Set(ids)]],
  );
  const slugs = new Map(rows.map(({ id, slug }) => [id, slug]));
  const changes = records.map(
    ({ item, action, before, after, addedEnvironment }) => {
      const next = toDesired(item.object_type, after, slugs);
      const previous = before ? toDesired(item.object_type, before, slugs) : {};
      if (addedEnvironment) previous.environment = null;
      const fields = Object.fromEntries(
        Object.entries(next)
          .filter(([key, value]) =>
            before
              ? JSON.stringify(previous[key]) !== JSON.stringify(value)
              : !isEmpty(value),
          )
          .map(([key, value]) => [
            key,
            { before: before ? previous[key] : null, after: value },
          ]),
      );
      return {
        index: item.index,
        ...('product_id' in after && { environment: after.environment }),
        object_type: item.object_type,
        slug: item.slug,
        action,
        revision: before?.revision ?? null,
        fields,
      };
    },
  );
  errors.sort((a, b) => a.index - b.index);
  const count = (action: string) =>
    changes.filter((change) => change.action === action).length;
  const plan = {
    plan_id: createHash('sha256')
      .update(JSON.stringify({ changes, errors }))
      .digest('hex'),
    summary: {
      create: count('create'),
      update: count('update'),
      unchanged: count('unchanged'),
      errors: errors.length,
    },
    changes,
    errors,
  };
  if (planId === null || errors.length || planId !== plan.plan_id) {
    await client.query('ROLLBACK TO SAVEPOINT desired_state');
    await client.query('RELEASE SAVEPOINT desired_state');
    if (planId === null) return plan;
    throw new DomainError(409, {
      code: errors.length ? 'PLAN_HAS_ERRORS' : 'PLAN_CHANGED',
      message: errors.length
        ? 'В плане есть ошибки, изменения не записаны'
        : 'Каталог изменился после построения плана. Подтвердите новый план.',
      plan,
    });
  }
  await client.query('RELEASE SAVEPOINT desired_state');
  return {
    ...plan,
    applied: true,
    objects: records
      .filter(({ action }) => action !== 'unchanged')
      .map(({ item, after }) => ({
        object_type: item.object_type,
        slug: item.slug,
        id: after.id,
        revision: after.revision,
      })),
  };
}

export function planChanges(pool: Pool, input: unknown, context: WriteContext) {
  const desired = desiredStateSchema.parse(input);
  return inTransaction(pool, (client) =>
    runDesiredState(client, desired, context, null, randomUUID()),
  );
}

export function applyChangesOn(
  client: PoolClient,
  input: unknown,
  { transaction_id, ...context }: WriteContext & { transaction_id: string },
) {
  const { plan_id, ...desired } = applyChangesSchema.parse(input);
  return runDesiredState(
    client,
    desired,
    context as WriteContext,
    plan_id,
    transaction_id,
  );
}

export function applyChanges(
  pool: Pool,
  input: unknown,
  context: WriteContext,
) {
  return inTransaction(pool, (client) =>
    applyChangesOn(client, input, { ...context, transaction_id: randomUUID() }),
  );
}
