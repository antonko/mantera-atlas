import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { AccessLevel, UserSession } from '@/server/db/auth';
import { inTransaction } from '@/server/db/client';
import {
  editableFields,
  findEntitiesByExternalKeys,
  getEntity,
  getEntityHistory,
  getRelations,
  listChanges,
  listEntities,
  previewArchive,
  readEntity,
  searchCatalog,
  type WriteContext,
  writeObject,
} from './catalog';
import {
  catalogSearchSchema,
  configurations,
  createSchemas,
  entityQuerySchemas,
  type ObjectType,
  objectTypeSchema,
  selectEnvironment,
  updateSchemas,
} from './catalog-schema';
import {
  applyChanges,
  applyChangesOn,
  applyChangesSchema,
  describeCatalog,
  desiredStateSchema,
  planChanges,
} from './desired-state';
import { DomainError, parseStored } from './errors';
import {
  archiveSchema,
  changesQuerySchema,
  createHostingSchema,
  externalKeysQuerySchema,
  historyQuerySchema,
  hostingSchema,
  operationSchema,
  revertSchema,
  slugSchema,
  updateHostingSchema,
  uuidSchema,
} from './hosting-schema';
import { getHosting, getHostingHistory, listHostings } from './hostings';
import { getProductDiagram } from './product-diagram';
import { getServiceImpact } from './service-impact';

export const entityTools = [
  ['Team', 'team', 'teams'],
  ['Environment', 'environment', 'environments'],
  ['Organization', 'organization', 'organizations'],
  ['Product', 'product', 'products'],
  ['Service', 'service', 'services'],
  ['Host', 'host', 'hosts'],
  ['Repository', 'repository', 'repositories'],
  ['KubernetesCluster', 'kubernetes_cluster', 'kubernetes_clusters'],
  ['DataResource', 'data_resource', 'data_resources'],
  ['ExternalSystem', 'external_system', 'external_systems'],
] as const;

export function requireCatalogAccess(
  user: UserSession | undefined,
  access: AccessLevel,
) {
  if (!user)
    throw new DomainError(401, {
      code: 'LOGIN_REQUIRED',
      message: 'Требуется вход в Atlas.',
    });
  if (access === 'editor' && user.access_level !== 'editor')
    throw new DomainError(403, {
      code: 'FORBIDDEN',
      message: 'Для изменения требуется право записи.',
    });
  return user;
}

function reader<S extends z.ZodType, R>(
  name: string,
  description: string,
  schema: S,
  handler: (pool: Pool, input: z.output<S>, user: UserSession) => Promise<R>,
) {
  return {
    name,
    description,
    schema,
    access: 'reader' as const,
    handler: (pool: Pool, input: unknown, user: UserSession) =>
      handler(pool, schema.parse(input), user),
  };
}

const id = z.strictObject({ id: uuidSchema });
export const catalogSearch = reader(
  'search_catalog',
  'Поиск сразу по всем типам: точный UUID или подстрока в названии, slug, описании, hostname, IP, URL и доменах ссылок или внешних ключах. exact ограничивает поиск точным именем, slug или UUID. object_type, archive и attention сужают выдачу.',
  catalogSearchSchema,
  (pool, input) => searchCatalog(pool, input),
);
export const objectRelations = reader(
  'get_object_relations',
  'Исходящие и входящие связи объекта, вычисленные ответственные и источник наследования. Без графической визуализации и impact.',
  id.extend({ object_type: objectTypeSchema }),
  (pool, input) => getRelations(pool, input.object_type, input.id),
);
export const hostingCard = reader(
  'get_hosting',
  'Карточка площадки по UUID.',
  id,
  (pool, input) => getHosting(pool, input.id),
);
export const productDependencies = reader(
  'get_product_dependencies',
  'Прямые зависимости сервисов продукта от сервисов, ресурсов данных и внешних систем.',
  id.extend({ environment: slugSchema.optional() }),
  async (pool, { id, environment }) => {
    const { nodes, edges } = await getProductDiagram(pool, id, environment);
    return {
      nodes: nodes.map(
        ({ id, name, slug, kind, member, environment, service_id }) => ({
          environment,
          service_id,
          id,
          name,
          slug,
          kind,
          member,
        }),
      ),
      edges: edges.map(({ source, target, relation, purpose }) => ({
        source,
        target,
        relation,
        purpose,
      })),
    };
  },
);
export function entityCard([type, singular]: (typeof entityTools)[number]) {
  return reader(
    `get_${singular}`,
    `Прочитать ${type} по UUID.`,
    type === 'Service' ? id.extend({ environment: slugSchema.optional() }) : id,
    async (pool, input) => {
      const entity = await getEntity(pool, type, input.id);
      if (
        'product_id' in entity &&
        'environment' in input &&
        typeof input.environment === 'string'
      ) {
        const code = input.environment;
        if (!configurations(entity).some((c) => c.environment === code))
          throw new DomainError(404, {
            code: 'NOT_FOUND',
            message: 'Окружение сервиса не найдено.',
          });
        return selectEnvironment(entity, code);
      }
      return entity;
    },
  );
}

export async function executeCatalogOperation<R>(
  pool: Pool,
  operation: {
    access: AccessLevel;
    handler: (pool: Pool, input: unknown, user: UserSession) => Promise<R>;
  },
  input: unknown,
  identify: () => UserSession | undefined | Promise<UserSession | undefined>,
) {
  const user = requireCatalogAccess(await identify(), operation.access);
  return operation.handler(pool, input, user);
}

type Mutation = 'create' | 'update' | 'archive' | 'restore' | 'revert';

function mcpContext(user: UserSession) {
  return {
    origin: 'mcp' as const,
    actor_user_id: user.id,
    actor_label: user.display_name,
  };
}

export function catalogMutation(type: ObjectType, action: Mutation) {
  const singular =
    type === 'Hosting'
      ? 'hosting'
      : entityTools.find((entry) => entry[0] === type)?.[1];
  const schema =
    action === 'create'
      ? type === 'Hosting'
        ? createHostingSchema
        : createSchemas[type]
      : action === 'update'
        ? type === 'Hosting'
          ? updateHostingSchema.extend(id.shape)
          : updateSchemas[type].safeExtend(id.shape)
        : (action === 'revert'
            ? revertSchema
            : action === 'archive'
              ? archiveSchema
              : operationSchema
          ).extend(id.shape);
  const hostingDescriptions = {
    create: 'Создать площадку. Повтор занятого slug не создаёт второй объект.',
    update: 'Заменить поля площадки. Нужна актуальная expected_revision.',
    archive: 'Архивировать площадку.',
    restore: 'Вернуть площадку из архива.',
    revert: 'Откатить площадку к прежней ревизии новым событием.',
  };
  const description =
    type === 'Hosting'
      ? hostingDescriptions[action]
      : action === 'create'
        ? `Создать ${type}. Повтор slug или внешнего ключа возвращает конфликт.`
        : action === 'update'
          ? `Заменить поля ${type} с expected_revision; связи редактируются на источнике.`
          : `${action}: ${type}, expected_revision обязателен.`;
  async function write(
    client: PoolClient,
    input: unknown,
    context: WriteContext & { transaction_id: string },
  ) {
    const parsed = schema.parse(input);
    if (action === 'create')
      return writeObject(client, type, null, action, parsed, context);
    if (!('id' in parsed)) throw new Error('MUTATION_ID_REQUIRED');
    const { id, ...fields } = parsed;
    return writeObject(client, type, id, action, fields, context);
  }
  return {
    name: `${action}_${singular}`,
    type,
    action,
    description:
      action === 'archive'
        ? 'Сначала вызови без plan_id. Покажи пользователю список удаляемых связей и последствия. Только после подтверждения повтори с полученными expected_revision и plan_id. При изменениях запроси подтверждение заново.'
        : description,
    schema,
    access: 'editor' as const,
    write,
    handler: (pool: Pool, input: unknown, user: UserSession) =>
      inTransaction(pool, async (client) => {
        if (action === 'archive') {
          const params = archiveSchema.extend(id.shape).parse(input);
          if (!params.plan_id) return previewArchive(client, type, params.id);
        }
        const { after } = await write(client, input, {
          ...mcpContext(user),
          transaction_id: randomUUID(),
        });
        if (
          type === 'Service' &&
          action === 'update' &&
          'product_id' in after
        ) {
          const { environment, remove_environment } =
            updateSchemas.Service.pick({
              environment: true,
              remove_environment: true,
            })
              .strip()
              .parse(input);
          if (environment && !remove_environment)
            return selectEnvironment(after, environment);
        }
        return type === 'Hosting' ? parseStored(hostingSchema, after) : after;
      }),
  };
}

export const objectMutations = (
  ['Hosting', ...entityTools.map((entry) => entry[0])] as const
).flatMap((type) =>
  (['create', 'update', 'archive', 'restore', 'revert'] as const).map(
    (action) => catalogMutation(type, action),
  ),
);
export const objectMutationByName = new Map(
  objectMutations.map((operation) => [operation.name, operation]),
);

export const patchObjectSchema = z.strictObject({
  id: uuidSchema,
  expected_revision: z.number().int().positive(),
  fields: z
    .record(z.string(), z.json())
    .refine((fields) => Object.keys(fields).length > 0),
  comment: z.string().max(2000).optional(),
});

export async function applyObjectPatch(
  client: PoolClient,
  operation: ReturnType<typeof catalogMutation>,
  raw: unknown,
  context: WriteContext & { transaction_id: string },
) {
  const { id, expected_revision, fields, comment } =
    patchObjectSchema.parse(raw);
  const current = await readEntity(client, operation.type, id);
  return operation.write(
    client,
    {
      ...editableFields(
        operation.type,
        'product_id' in current && typeof fields.environment === 'string'
          ? selectEnvironment(current, slugSchema.parse(fields.environment))
          : current,
      ),
      ...fields,
      id,
      expected_revision,
      comment,
    },
    context,
  );
}

export const applyCatalogChanges = {
  name: 'apply_changes',
  description:
    'Применить подтверждённый план: тот же запрос, что в plan_changes, и его plan_id. Всё одной транзакцией или ничего; при изменении каталога — PLAN_CHANGED с новым планом.',
  schema: applyChangesSchema,
  access: 'editor' as const,
  handler: (pool: Pool, input: unknown, user: UserSession) =>
    applyChanges(pool, input, mcpContext(user)),
  write: applyChangesOn,
};

export const catalogPlan = reader(
  'plan_changes',
  'План по желаемому состоянию: objects [{ object_type, slug?, fields }], связи по slug. Возвращает diff по полям, ошибки и plan_id; ничего не записывает. Поля типов — describe_catalog.',
  desiredStateSchema,
  (pool, input, user) => planChanges(pool, input, mcpContext(user)),
);
export const serviceImpact = reader(
  'get_service_impact',
  'Кого потенциально затронет отказ сервиса: зависимые сервисы и продукты, путь, сила и команда. Только Service. Ничего не записывает.',
  id.extend({
    object_type: objectTypeSchema,
    environment: slugSchema.optional(),
  }),
  (pool, { id, object_type, environment }) => {
    if (object_type !== 'Service')
      throw new DomainError(400, {
        code: 'VALIDATION_ERROR',
        message: 'Влияние в этом срезе считается только для сервиса',
      });
    return getServiceImpact(pool, id, environment);
  },
);
export function objectHistory(type: ObjectType) {
  const singular =
    type === 'Hosting'
      ? 'hosting'
      : entityTools.find((entry) => entry[0] === type)?.[1];
  return reader(
    `list_${singular}_history`,
    type === 'Hosting'
      ? 'История площадки.'
      : `История ${type}, включая изменение входящих связей.`,
    historyQuerySchema.extend(id.shape),
    (pool, { id, ...query }) =>
      type === 'Hosting'
        ? getHostingHistory(pool, id, query)
        : getEntityHistory(pool, type, id, query),
  );
}

export function objectList(type: ObjectType) {
  const plural =
    type === 'Hosting'
      ? 'hostings'
      : entityTools.find((entry) => entry[0] === type)?.[2];
  return reader(
    `list_${plural}`,
    type === 'Hosting'
      ? 'Список площадок с поиском q (название, провайдер, ID, домены ссылок, внешние ключи), фильтрами archive и attention и пагинацией.'
      : `Список ${plural} с серверными фильтрами и пагинацией.`,
    entityQuerySchemas[type],
    (pool, query) =>
      type === 'Hosting'
        ? listHostings(pool, query)
        : listEntities(pool, type, query),
  );
}

export const catalogOperations = [
  objectList('Hosting'),
  hostingCard,
  objectHistory('Hosting'),
  reader(
    'list_changes',
    'Общий журнал объектов каталога.',
    changesQuerySchema,
    listChanges,
  ),
  ...entityTools.flatMap((entry) => [
    objectList(entry[0]),
    entityCard(entry),
    objectHistory(entry[0]),
  ]),
  reader(
    'find_objects_by_external_keys',
    'Точное совпадение до 100 внешних ключей с учётом фильтра archive. Для сверки перед импортом укажи archive=all. Для каждого ключа — ссылка на объект или null.',
    externalKeysQuerySchema,
    findEntitiesByExternalKeys,
  ),
  catalogSearch,
  productDependencies,
  reader(
    'describe_catalog',
    'Типы каталога: поля, enum, связи, порядок создания и правила желаемого состояния для plan_changes.',
    z.strictObject({}),
    async () => describeCatalog(),
  ),
  catalogPlan,
  serviceImpact,
  objectRelations,
  ...objectMutations,
  applyCatalogChanges,
] as const;
