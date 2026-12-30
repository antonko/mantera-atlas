import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { serviceMatch } from '@/server/db/service-search';
import {
  archivePlan,
  cleanupActor,
  detach,
  protectArchiveChanges,
} from './archive';
import {
  catalogEventSchema,
  catalogSearchSchema,
  configurationFields,
  configurations,
  createSchemas,
  type Entity,
  entityFieldsSchemas,
  entityQuerySchemas,
  entitySchemas,
  type ObjectType,
  objectTypeSchema,
  objectTypes,
  type Service,
  type ServiceEnvironment,
  selectEnvironment,
  serviceEnvironmentSchema,
  serviceFieldsSchema,
  serviceRelationFields,
  serviceRelations,
  serviceSnapshotSchema,
  updateSchemas,
} from './catalog-schema';
import { DomainError, parseStored } from './errors';
import {
  archiveSchema,
  changesQuerySchema,
  externalKeysQuerySchema,
  historyQuerySchema,
  operationSchema,
  revertSchema,
  slugSchema,
  uuidSchema,
} from './hosting-schema';

export const tables = {
  Hosting: 'hostings',
  Team: 'teams',
  Environment: 'environments',
  Organization: 'organizations',
  Product: 'products',
  Service: 'services',
  Host: 'hosts',
  Repository: 'repositories',
  KubernetesCluster: 'kubernetes_clusters',
  DataResource: 'data_resources',
  ExternalSystem: 'external_systems',
} as const satisfies Record<ObjectType, string>;
export const referenceTargets = {
  hosting_id: 'Hosting',
  owner_team_id: 'Team',
  organization_id: 'Organization',
  customer_organization_id: 'Organization',
  product_id: 'Product',
  host_id: 'Host',
  kubernetes_cluster_id: 'KubernetesCluster',
} as const satisfies Record<string, ObjectType>;

function inheritsHostingOwner(type: ObjectType) {
  return (
    type === 'Host' || type === 'DataResource' || type === 'KubernetesCluster'
  );
}

function ownerSource(type: ObjectType, object: Entity) {
  if ('product_id' in object && object.product_id)
    return { object_type: 'Product', id: object.product_id } as const;
  if (inheritsHostingOwner(type) && 'hosting_id' in object && object.hosting_id)
    return {
      object_type: 'Hosting',
      id: object.hosting_id,
    } as const;
  return null;
}

type OwnerSource = NonNullable<ReturnType<typeof ownerSource>>;
type OwnerSourceRow = {
  id: string;
  name: string;
  slug: string;
  owner_team_id: string | null;
};

type Connection = Pool | PoolClient;
type EntityRow = Record<string, unknown> & {
  created_at: Date;
  updated_at: Date;
  archived_at: Date | null;
};
const sharedColumns = `o.*, COALESCE((
  SELECT jsonb_agg(jsonb_build_object('key', b.key, 'url', b.url) || CASE WHEN b.environment IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('environment',b.environment) END ORDER BY b.key)
  FROM external_keys b WHERE b.object_type = $1 AND b.object_id = o.id
), '[]'::jsonb) AS external_keys`;
const environmentRelations = serviceRelationFields.filter(
  (field) => field !== 'repositories',
);
const serviceColumns = `
 COALESCE((SELECT jsonb_agg(jsonb_build_object('repository_id',repository_id) ORDER BY repository_id) FROM service_repositories WHERE service_id=o.id),'[]') AS repositories,
 (SELECT jsonb_agg((to_jsonb(se)-'service_id'-'node_id') || jsonb_build_object(
 ${environmentRelations
   .map((field) => {
     const { key } = serviceRelations[field];
     const strip =
       field === 'dependencies'
         ? " - (CASE WHEN r.target_environment=r.environment THEN 'target_environment' ELSE '' END)"
         : '';
     return `'${field}',COALESCE((SELECT jsonb_agg(to_jsonb(r)-'service_id'-'environment'${strip} ORDER BY r.${key})
 FROM service_${field} r WHERE r.service_id=se.service_id AND r.environment=se.environment),'[]'::jsonb)`;
   })
   .join(',')}) ORDER BY se.environment='production' DESC,se.environment)
 FROM service_environments se WHERE se.service_id=o.id) AS configurations`;
const entityColumns = (type: ObjectType) =>
  type === 'Service' ? `${sharedColumns}, ${serviceColumns}` : sharedColumns;
const webContextSchema = z.strictObject({
  origin: z.literal('web'),
  actor_user_id: z.uuid(),
  actor_label: z.string().min(1),
});
export type WebContext = z.infer<typeof webContextSchema>;
const contextSchema = z.discriminatedUnion('origin', [
  webContextSchema,
  webContextSchema.extend({ origin: z.literal('mcp') }),
  webContextSchema.extend({ origin: z.literal('chat') }),
  z.strictObject({
    origin: z.literal('import'),
    actor_label: z.string().trim().max(200).nullable().optional(),
  }),
]);
export type WriteContext = z.input<typeof contextSchema>;
const missing = () =>
  new DomainError(404, {
    code: 'NOT_FOUND',
    message: 'Объект или версия не найдены',
  });
export function generatedSlug(name: string) {
  const letters: Record<string, string> = {
    а: 'a',
    б: 'b',
    в: 'v',
    г: 'g',
    д: 'd',
    е: 'e',
    ё: 'yo',
    ж: 'zh',
    з: 'z',
    и: 'i',
    й: 'y',
    к: 'k',
    л: 'l',
    м: 'm',
    н: 'n',
    о: 'o',
    п: 'p',
    р: 'r',
    с: 's',
    т: 't',
    у: 'u',
    ф: 'f',
    х: 'kh',
    ц: 'ts',
    ч: 'ch',
    ш: 'sh',
    щ: 'shch',
    ъ: '',
    ы: 'y',
    ь: '',
    э: 'e',
    ю: 'yu',
    я: 'ya',
  };
  const value = [...name.toLowerCase()]
    .map((letter) => letters[letter] ?? letter)
    .join('')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100)
    .replace(/-$/g, '');
  if (!value)
    throw new DomainError(400, {
      code: 'SLUG_REQUIRED',
      message: 'Укажите slug латиницей',
      issues: [
        { path: ['slug'], message: 'Не удалось получить slug из названия' },
      ],
    });
  return slugSchema.parse(value);
}

function parseEntityRow(type: ObjectType, row: EntityRow): Entity {
  if (type === 'Service') {
    const [first, ...rest] = (row.configurations ?? []) as ServiceEnvironment[];
    delete row.configurations;
    Object.assign(row, first, { other_environments: rest });
  }
  return parseStored<Entity>(entitySchemas[type], {
    ...row,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    archived_at: row.archived_at?.toISOString() ?? null,
  });
}

export async function readEntity(
  connection: Connection,
  type: ObjectType,
  value: string,
  column: 'id' | 'slug' = 'id',
): Promise<Entity> {
  const {
    rows: [row],
  } = await connection.query<EntityRow>(
    `SELECT ${entityColumns(type)} FROM ${tables[type]} o WHERE o.${column} = $2`,
    [type, value],
  );
  if (!row) throw missing();
  return parseEntityRow(type, row);
}
export function editableFields(type: ObjectType, entity: Entity) {
  const shape = entityFieldsSchemas[type].shape;
  return Object.fromEntries(
    Object.entries(entity).filter(
      ([key, value]) =>
        key in shape && !(key === 'hosting_kind' && value === null),
    ),
  );
}

export async function getEntity(
  pool: Connection,
  type: ObjectType,
  id: unknown,
) {
  objectTypeSchema.parse(type);
  return readEntity(pool, type, uuidSchema.parse(id));
}
async function externalKeyOwner(connection: Connection, key: string) {
  const {
    rows: [row],
  } = await connection.query<{
    id: string;
    object_type: ObjectType;
    slug: string;
    archived_at: Date | null;
  }>(
    'SELECT c.id, c.object_type, c.slug, c.archived_at FROM external_keys k JOIN catalog_objects c ON c.object_type=k.object_type AND c.id=k.object_id WHERE k.key=$1',
    [key],
  );
  return row
    ? { ...row, archived_at: row.archived_at?.toISOString() ?? null }
    : null;
}

export async function findEntitiesByExternalKeys(pool: Pool, input: unknown) {
  const { keys, archive } = externalKeysQuerySchema.parse(input);
  const { rows } = await pool.query<{
    key: string;
    environment: string | null;
    id: string;
    object_type: ObjectType;
    slug: string;
    archived_at: Date | null;
  }>(
    `SELECT k.key,k.environment, c.id, c.object_type, c.slug, c.archived_at
     FROM external_keys k JOIN catalog_objects c ON c.object_type=k.object_type AND c.id=k.object_id
     WHERE k.key=ANY($1::text[]) AND ($2='all' OR (c.archived_at IS NULL)=($2='active'))`,
    [keys, archive],
  );
  const owners = new Map(
    rows.map(({ key, environment, archived_at, ...owner }) => [
      key,
      {
        ...owner,
        ...(environment && { environment }),
        archived_at: archived_at?.toISOString() ?? null,
      },
    ]),
  );
  return {
    items: keys.map((key) => ({ key, object: owners.get(key) ?? null })),
  };
}

export async function getEntityBySlug(
  pool: Pool,
  type: ObjectType,
  slug: unknown,
) {
  objectTypeSchema.parse(type);
  return readEntity(pool, type, slugSchema.parse(slug), 'slug');
}
export async function listEntities(
  pool: Pool,
  type: ObjectType,
  input: unknown = {},
) {
  objectTypeSchema.parse(type);
  const query = entityQuerySchemas[type].parse(input);
  const values: unknown[] = [];
  const conditions = ['c.object_type = $1'];
  let match = '';
  const scoped =
    type === 'Service' &&
    'environment' in query &&
    typeof query.environment === 'string'
      ? query.environment
      : undefined;
  values.push(type);
  const kubernetes = 'placement' in query && query.placement === 'kubernetes';
  if (type === 'Service' && (query.q || scoped || kubernetes)) {
    const term = `$${values.push(query.q ?? '')}`;
    const environment = scoped ? `$${values.push(scoped)}` : undefined;
    match = serviceMatch(term, environment, kubernetes);
    conditions.push('hit.environment IS NOT NULL');
  }
  for (const [key, value] of Object.entries(
    query as Record<string, string | number | undefined>,
  )) {
    if (
      ['page', 'page_size'].includes(key) ||
      value === undefined ||
      value === ''
    )
      continue;
    if (key === 'archive') {
      if (value === 'all') continue;
      conditions.push(
        `c.archived_at IS ${value === 'active' ? '' : 'NOT '}NULL`,
      );
      continue;
    }
    if (key === 'attention') {
      values.push(value === 'required');
      conditions.push(`o.needs_attention = $${values.length}`);
      continue;
    }
    if (type === 'Service' && ['environment', 'placement', 'q'].includes(key))
      continue;
    values.push(value);
    const parameter = `$${values.length}`;
    if (key === 'q')
      conditions.push(`strpos(lower(c.search_text), lower(${parameter})) > 0`);
    else conditions.push(`o.${key} = ${parameter}`);
  }
  const from = `FROM catalog_objects c JOIN ${tables[type]} o ON o.id=c.id ${match} WHERE ${conditions.join(' AND ')}`;
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const total = (
      await client.query(`SELECT count(*)::int AS count ${from}`, values)
    ).rows[0].count as number;
    const { rows } = await client.query<EntityRow>(
      `SELECT ${entityColumns(type)} ${match ? ',hit.environment matched_environment' : ''} ${from} ORDER BY c.name, c.id LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, query.page_size, (query.page - 1) * query.page_size],
    );
    const items = rows.map((row) => {
      const code = row.matched_environment ?? scoped;
      delete row.matched_environment;
      const item = parseEntityRow(type, row);
      return 'environment' in item && typeof code === 'string'
        ? selectEnvironment(item, code)
        : item;
    });
    await client.query('COMMIT');
    return { items, total, page: query.page, page_size: query.page_size };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

type CatalogSearchRow = Pick<Entity, 'id' | 'slug' | 'name'> & {
  environment: string | null;
  object_type: ObjectType;
  archived_at: Date | null;
};

export async function searchCatalog(
  pool: Pool,
  input: unknown,
  order: 'name' | 'relevance' = 'name',
) {
  const query = catalogSearchSchema.parse(input);
  const values: unknown[] = [query.q];
  const textMatch =
    "(CASE WHEN c.object_type='Service' THEN hit.environment IS NOT NULL ELSE strpos(lower(c.search_text),lower($1))>0 END)";
  const exactMatches = ['lower(name) = lower($1)', 'slug = lower($1)'];
  const conditions = [textMatch];
  if (uuidSchema.safeParse(query.q).success) {
    values.push(query.q);
    const idMatch = `id = $${values.length}::uuid`;
    conditions[0] = `(${idMatch} OR ${textMatch})`;
    exactMatches.push(idMatch);
  }
  if (query.exact) conditions[0] = `(${exactMatches.join(' OR ')})`;
  if (query.object_type) {
    values.push(query.object_type);
    conditions.push(`object_type = $${values.length}`);
  }
  if (query.archive !== 'all')
    conditions.push(
      `archived_at IS ${query.archive === 'active' ? '' : 'NOT '}NULL`,
    );
  if (query.attention) {
    values.push(query.attention === 'required');
    conditions.push(`needs_attention = $${values.length}`);
  }
  const where = `FROM catalog_objects c ${serviceMatch('$1')} WHERE ${conditions.join(' AND ')}`;
  const sort =
    order === 'relevance'
      ? `(${exactMatches.join(' OR ')}) DESC, (archived_at IS NOT NULL), name, id`
      : 'name, id';
  const [count, page] = await Promise.all([
    pool.query(`SELECT count(*)::int AS count ${where}`, values),
    pool.query<CatalogSearchRow>(
      `SELECT object_type, id, slug, name, archived_at, hit.environment ${where} ORDER BY ${sort} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, query.page_size, (query.page - 1) * query.page_size],
    ),
  ]);
  return {
    items: page.rows.map(({ environment, ...row }) => ({
      ...row,
      ...(environment && { environment }),
      archived_at: row.archived_at?.toISOString() ?? null,
    })),
    total: count.rows[0].count as number,
    page: query.page,
    page_size: query.page_size,
  };
}

async function slugConflict(
  pool: Connection,
  type: ObjectType,
  fields: Record<string, unknown> | undefined,
  currentId: string | null,
) {
  if (fields?.slug) {
    const found = await pool.query(
      `SELECT id, slug, archived_at FROM ${tables[type]} WHERE slug = $1 AND id IS DISTINCT FROM $2::uuid`,
      [fields.slug, currentId],
    );
    if (found.rows[0])
      return new DomainError(409, {
        code: 'SLUG_CONFLICT',
        message: found.rows[0].archived_at
          ? 'Этот slug занят объектом в архиве'
          : 'Этот slug уже занят',
        existing: {
          ...found.rows[0],
          object_type: found.rows[0].object_type ?? type,
          archived_at: found.rows[0].archived_at?.toISOString() ?? null,
        },
      });
  }
  return null;
}

function invalidRelation(
  path: (string | number)[],
  message = 'Цель связи отсутствует или находится в архиве',
) {
  return new DomainError(400, {
    code: 'INVALID_RELATION',
    message,
    issues: [{ path, message }],
  });
}

async function writeServiceRelations(
  client: PoolClient,
  objectId: string,
  fields: Record<string, unknown>,
  before: Record<string, unknown> | null,
  environment?: string,
) {
  const references: string[] = [];
  for (const field of serviceRelationFields) {
    if (environment ? field === 'repositories' : field !== 'repositories')
      continue;
    const { target, key, attributes } = serviceRelations[field];
    const links = fields[field] as Record<string, string | boolean | null>[];
    const previous = (before?.[field] ?? []) as Record<string, unknown>[];
    const old = new Map<string, unknown>(
      previous.map((link) => [
        String((link as Record<string, unknown>)[key]),
        link,
      ]),
    );
    const seen = new Set<string>();
    const added: string[] = [];
    const changed: string[] = [];
    for (const [index, link] of links.entries()) {
      const id = String(link[key]);
      if (seen.has(id))
        throw invalidRelation([field, index, key], 'Цель связи уже выбрана');
      if (target === 'Service' && id === objectId)
        throw invalidRelation(
          [field, index, key],
          'Сервис не может зависеть от себя',
        );
      seen.add(id);
      if (!old.has(id)) added.push(id);
      if (JSON.stringify(old.get(id)) !== JSON.stringify(link))
        changed.push(id);
    }
    if (added.length) {
      const found = await client.query<{ id: string }>(
        `SELECT id FROM ${tables[target]} WHERE id=ANY($1::uuid[]) AND archived_at IS NULL ORDER BY id FOR SHARE`,
        [added],
      );
      if (found.rowCount !== added.length) {
        const valid = new Set(found.rows.map(({ id }) => id));
        const index = links.findIndex(
          (link) =>
            !old.has(String(link[key])) && !valid.has(String(link[key])),
        );
        throw invalidRelation([field, index, key]);
      }
    }
    if (field === 'dependencies' && changed.length) {
      const targets = links.filter((link) =>
        changed.includes(String(link[key])),
      );
      const valid = await client.query(
        `SELECT se.service_id FROM service_environments se JOIN unnest($1::uuid[],$2::text[]) t(id,code) ON t.id=se.service_id AND t.code=se.environment FOR SHARE OF se`,
        [
          targets.map((link) => link[key]),
          targets.map((link) => link.target_environment ?? environment),
        ],
      );
      if (valid.rowCount !== targets.length)
        throw invalidRelation(
          [field],
          'У выбранного сервиса нет указанного окружения. Выберите окружение зависимости.',
        );
    }
    const removed = [...old.keys()].filter((id) => !seen.has(id));
    if (removed.length)
      await client.query(
        `DELETE FROM service_${field} WHERE service_id=$1 AND ${key}=ANY($2::uuid[])${environment ? ' AND environment=$3' : ''}`,
        environment ? [objectId, removed, environment] : [objectId, removed],
      );
    if (changed.length) {
      const attrs =
        field === 'dependencies'
          ? [...attributes, 'target_environment']
          : attributes;
      const columns = [key, ...attrs].join(',');
      const conflict = attrs.length
        ? `DO UPDATE SET ${attrs.map((attribute) => `${attribute}=excluded.${attribute}`).join(',')}`
        : 'DO NOTHING';
      const changedIds = new Set(changed);
      const owner = environment ? 'service_id,environment' : 'service_id';
      await client.query(
        `INSERT INTO service_${field} (${owner},${columns})
          SELECT $1,${environment ? 'environment,' : ''}${columns} FROM jsonb_populate_recordset(NULL::service_${field}, $2::jsonb)
          ON CONFLICT (${owner},${key}) ${conflict}`,
        [
          objectId,
          JSON.stringify(
            links
              .filter((link) => changedIds.has(String(link[key])))
              .map((link) => ({
                ...link,
                environment,
                target_environment: link.target_environment ?? environment,
              })),
          ),
        ],
      );
    }
    references.push(...changed, ...removed);
  }
  return references;
}

async function writeConfigurations(
  client: PoolClient,
  id: string,
  configs: ServiceEnvironment[],
  before: Service | null,
) {
  const old = new Map(
    before ? configurations(before).map((c) => [c.environment, c]) : [],
  );
  if (!configs.length)
    throw invalidRelation(
      ['environment'],
      'Оставьте хотя бы одно окружение сервиса.',
    );
  const active = await client.query(
    'SELECT slug FROM environments WHERE slug=ANY($1::text[]) AND archived_at IS NULL ORDER BY slug FOR SHARE',
    [configs.map((c) => c.environment)],
  );
  if (active.rowCount !== configs.length)
    throw invalidRelation(
      ['environment'],
      'Окружение отсутствует в справочнике или в архиве.',
    );
  const references: string[] = [];
  for (const config of configs) {
    const {
      environment,
      web_exposure,
      monitoring_url,
      metrics_url,
      logs_url,
      error_tracking_url,
      stack,
      environment_links,
    } = config;
    const previous = old.get(environment);
    old.delete(environment);
    if (JSON.stringify(previous) === JSON.stringify(config)) continue;
    await client.query(
      `INSERT INTO service_environments(service_id,environment,web_exposure,monitoring_url,metrics_url,logs_url,error_tracking_url,stack,environment_links)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(service_id,environment) DO UPDATE SET web_exposure=$3,monitoring_url=$4,metrics_url=$5,logs_url=$6,error_tracking_url=$7,stack=$8,environment_links=$9`,
      [
        id,
        environment,
        web_exposure,
        monitoring_url,
        metrics_url,
        logs_url,
        error_tracking_url,
        JSON.stringify(stack),
        JSON.stringify(environment_links),
      ],
    );
    references.push(
      ...(await writeServiceRelations(
        client,
        id,
        config,
        previous ?? null,
        environment,
      )),
    );
  }
  for (const [code, previous] of old) {
    await client.query(
      'SELECT 1 FROM service_environments WHERE service_id=$1 AND environment=$2 FOR UPDATE',
      [id, code],
    );
    const consumers = await client.query(
      'SELECT 1 FROM service_dependencies WHERE depends_on_service_id=$1 AND target_environment=$2 LIMIT 1',
      [id, code],
    );
    if (consumers.rowCount)
      throw invalidRelation(
        ['environment'],
        'Сначала снимите входящие зависимости от этого окружения.',
      );
    references.push(
      ...(await writeServiceRelations(
        client,
        id,
        serviceEnvironmentSchema.parse({ environment: code }),
        previous,
        code,
      )),
    );
    await client.query(
      'DELETE FROM service_environments WHERE service_id=$1 AND environment=$2',
      [id, code],
    );
  }
  return references;
}
export async function createEntity(
  pool: Pool,
  type: ObjectType,
  input: unknown,
  context: WriteContext,
) {
  return writeEntity(pool, type, null, 'create', input, context);
}
export async function updateEntity(
  pool: Pool,
  type: ObjectType,
  id: unknown,
  input: unknown,
  context: WriteContext,
) {
  return writeEntity(
    pool,
    type,
    uuidSchema.parse(id),
    'update',
    input,
    context,
  );
}
export async function operateEntity(
  pool: Pool,
  type: ObjectType,
  id: unknown,
  action: 'archive' | 'restore' | 'revert',
  input: unknown,
  context: WriteContext,
) {
  return writeEntity(pool, type, uuidSchema.parse(id), action, input, context);
}

export async function environmentArchiveReason(db: Connection, code: string) {
  if (code === 'production')
    return 'Базовое окружение Production нельзя архивировать.';
  const {
    rows: [{ total }],
  } = await db.query<{ total: number }>(
    'SELECT count(*)::int AS total FROM service_environments WHERE environment=$1',
    [code],
  );
  return total
    ? `Сервисов с этим окружением, включая архивные: ${total}. Сначала уберите окружение из сервисов.`
    : null;
}
async function checkEnvironmentArchive(db: Connection, code: string) {
  const reason = await environmentArchiveReason(db, code);
  if (reason) throw invalidRelation(['slug'], reason);
}

export async function previewArchive(
  pool: Connection,
  type: ObjectType,
  id: string,
) {
  const object = await getEntity(pool, type, id);
  if (object.archived_at) throw archivedError();
  if (type === 'Environment') await checkEnvironmentArchive(pool, object.slug);
  return archivePlan(
    type,
    object.id,
    object.revision,
    object.name,
    await getEntityRelations(pool, type, object),
  );
}
function archivedError() {
  return new DomainError(409, {
    code: 'ARCHIVED_OBJECT',
    message: 'Объект в архиве. Сначала восстановите его.',
  });
}
const referenceColumns = Object.keys(referenceTargets);

type WriteAction = 'create' | 'update' | 'archive' | 'restore' | 'revert';

async function writeEntity(
  pool: Pool,
  type: ObjectType,
  id: string | null,
  action: WriteAction,
  input: unknown,
  context: WriteContext,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { after } = await writeObject(client, type, id, action, input, {
      ...context,
      transaction_id: randomUUID(),
    });
    await client.query('COMMIT');
    return after;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Пишет объект и событие внутри уже открытой транзакции. При ошибке откатывается
// только к своему savepoint, поэтому вызывающий может продолжить транзакцию.
export async function writeObject(
  client: PoolClient,
  type: ObjectType,
  id: string | null,
  action: WriteAction,
  input: unknown,
  rawContext: WriteContext & { transaction_id: string },
) {
  return persistObject(client, type, id, action, input, rawContext);
}

async function persistObject(
  client: PoolClient,
  type: ObjectType,
  id: string | null,
  action: WriteAction,
  input: unknown,
  rawContext: WriteContext & { transaction_id: string },
  unlink?: Set<string>,
) {
  objectTypeSchema.parse(type);
  const { transaction_id, ...author } = rawContext;
  const context = contextSchema.parse(author);
  const parsed =
    action === 'create'
      ? createSchemas[type].parse(input)
      : action === 'update'
        ? updateSchemas[type].parse(input)
        : action === 'revert'
          ? revertSchema.parse(input)
          : action === 'archive'
            ? archiveSchema.parse(input)
            : operationSchema.parse(input);
  let fields: Record<string, unknown> | undefined;
  await client.query('SAVEPOINT write_object');
  try {
    let before: Entity | null = null;
    if (id) {
      // Читаем внешние ключи после блокировки, чтобы увидеть предыдущую завершённую запись.
      await client.query(
        `SELECT id FROM ${tables[type]} WHERE id=$1 FOR UPDATE`,
        [id],
      );
      before = await readEntity(client, type, id);
    }
    const service = before && 'product_id' in before ? before : null;
    const code =
      ('environment' in parsed &&
        typeof parsed.environment === 'string' &&
        parsed.environment) ||
      service?.environment ||
      'production';
    const selected = service ? selectEnvironment(service, code) : null;
    if (
      before &&
      'expected_revision' in parsed &&
      before.revision !== parsed.expected_revision
    )
      throw new DomainError(409, {
        code: 'REVISION_CONFLICT',
        message: 'Объект изменён другим посетителем. Сравните версии.',
        current:
          service && configurations(service).some((c) => c.environment === code)
            ? (selected ?? before)
            : before,
      });
    if (before?.archived_at && action !== 'restore' && !unlink)
      throw archivedError();
    if (action === 'restore' && !before?.archived_at)
      throw new DomainError(409, {
        code: 'NOT_ARCHIVED',
        message: 'Объект уже вне архива.',
      });
    let others = structuredClone(selected?.other_environments ?? []);
    if (type === 'Environment' && before && action === 'archive')
      await checkEnvironmentArchive(client, before.slug);
    let archivedAt = before?.archived_at ?? null;
    let targetRevision: number | null = null;
    if (action === 'create' || action === 'update') {
      fields = entityFieldsSchemas[type].parse({
        needs_attention: before?.needs_attention,
        attention_note: before?.attention_note,
        ...(before &&
          'hosting_kind' in before && {
            hosting_kind: before.hosting_kind,
          }),
        ...(selected && editableFields('Service', selected)),
        ...Object.fromEntries(
          Object.entries(parsed).filter(
            ([key, value]) =>
              key !== 'comment' &&
              key !== 'remove_environment' &&
              key !== 'expected_revision' &&
              value !== undefined,
          ),
        ),
        external_keys:
          ('external_keys' in parsed ? parsed.external_keys : undefined) ??
          before?.external_keys,
      });
      fields.slug ??= before?.slug ?? generatedSlug(String(fields.name));
    } else {
      if (!before) throw missing();
      const {
        id: _id,
        revision: _revision,
        created_at: _created,
        updated_at: _updated,
        archived_at: _archived,
        ...editable
      } = before;
      fields = entityFieldsSchemas[type].parse({
        ...Object.fromEntries(
          Object.entries(editable).filter(
            ([key]) => key in entityFieldsSchemas[type].shape,
          ),
        ),
      });
      if (action === 'archive') {
        // Блокировка цели запрещает новые ссылки. Повторное чтение после блокировки
        // источников учитывает параллельное снятие или изменение существующих связей.
        const sources = await client.query<{
          source_type: ObjectType;
          source_id: string;
        }>(
          'SELECT DISTINCT source_type,source_id FROM graph_edges WHERE target_type=$1 AND target_id=$2 ORDER BY source_type,source_id',
          [type, before.id],
        );
        for (const { source_type, source_id } of sources.rows)
          await client.query(
            `SELECT id FROM ${tables[source_type]} WHERE id=$1 FOR UPDATE`,
            [source_id],
          );
        const plan = archivePlan(
          type,
          before.id,
          before.revision,
          before.name,
          await getEntityRelations(client, type, before),
        );
        if (!('plan_id' in parsed) || parsed.plan_id !== plan.plan_id)
          throw new DomainError(409, {
            code: 'PROPOSAL_CHANGED',
            message:
              'Проверьте актуальные связи и подтвердите архивирование заново.',
          });
        const targets = new Set([before.id]);
        for (const source of new Map(
          plan.relations.incoming.map((row) => [row.source_id, row]),
        ).values()) {
          await unlinkSource(
            client,
            source.source_type,
            source.source_id,
            targets,
            rawContext,
          );
        }
        detach(fields, referenceColumns);
        archivedAt = new Date().toISOString();
      }
      if (action === 'restore') archivedAt = null;
      if (action === 'revert' && 'target_revision' in parsed) {
        targetRevision = revertSchema.parse(parsed).target_revision;
        const past = await client.query(
          'SELECT after FROM audit_events WHERE object_type = $1 AND object_id = $2 AND revision = $3',
          [type, id, targetRevision],
        );
        if (!past.rows[0]) throw missing();
        const snapshot = parseStored<Entity>(
          type === 'Service' ? serviceSnapshotSchema : entitySchemas[type],
          past.rows[0].after,
        );
        const {
          id: _pastId,
          revision: _pastRevision,
          created_at: _pastCreated,
          updated_at: _pastUpdated,
          archived_at: _pastArchived,
          ...pastFields
        } = snapshot;
        if ('other_environments' in snapshot)
          others = snapshot.other_environments;
        fields = entityFieldsSchemas[type].parse({
          ...Object.fromEntries(
            Object.entries(pastFields).filter(
              ([key]) => key in entityFieldsSchemas[type].shape,
            ),
          ),
        });
        if (service) fields.other_environments = others;
        await protectArchiveChanges(
          client,
          type,
          before.id,
          targetRevision,
          fields,
          { ...before },
          referenceColumns,
        );
      }
    }
    if (type === 'Environment' && before && fields.slug !== before.slug)
      throw invalidRelation(
        ['slug'],
        'Код окружения постоянный. Можно изменить название.',
      );
    if (unlink) detach(fields, referenceColumns, unlink);
    if (unlink || action === 'archive')
      for (const other of others) detach(other, [], unlink);
    const remove = 'remove_environment' in parsed && parsed.remove_environment;
    if (
      remove &&
      (!('environment' in parsed && parsed.environment) ||
        !service ||
        !configurations(service).some((c) => c.environment === code))
    )
      throw invalidRelation(['environment'], 'Конфигурация не найдена.');
    const configs = others;
    if (type === 'Service' && !remove)
      configs.unshift(configurationFields.parse(fields));
    if (!fields.needs_attention) fields.attention_note = null;
    let externalKeys = fields.external_keys as Entity['external_keys'];
    if (service && action === 'update') {
      // Редактор передаёт все ключи. Ключи соседних конфигураций нельзя
      // затереть при частичном обновлении через MCP.
      const unrelated = service.external_keys.filter(
        (k) => k.environment && k.environment !== code,
      );
      for (const entry of externalKeys) {
        if (
          entry.environment &&
          entry.environment !== code &&
          !unrelated.some(
            (old) =>
              old.key === entry.key &&
              old.environment === entry.environment &&
              old.url === entry.url,
          )
        )
          throw invalidRelation(
            ['external_keys'],
            'Изменяйте ключи в соответствующем окружении.',
          );
      }
      externalKeys = [
        ...unrelated,
        ...externalKeys.filter(
          (k) => !k.environment || (!remove && k.environment === code),
        ),
      ];
      serviceFieldsSchema.shape.external_keys.parse(externalKeys);
    }
    const keys = externalKeys.map(({ key }) => key);
    if (new Set(keys).size !== keys.length)
      throw new DomainError(409, {
        code: 'EXTERNAL_KEY_CONFLICT',
        message: 'Внешний ключ повторяется в запросе',
      });
    const objectId = id ?? randomUUID();
    const references: string[] = [];
    for (const [column, targetType] of Object.entries(referenceTargets)) {
      const target = fields[column];
      const previous =
        before && column in before ? before[column as keyof Entity] : null;
      if (target) {
        const found = await client.query(
          `SELECT archived_at FROM ${tables[targetType]} WHERE id=$1 FOR SHARE`,
          [target],
        );
        if (!found.rows[0] || found.rows[0].archived_at)
          throw invalidRelation([column]);
      }
      if (previous !== target)
        for (const value of [previous, target])
          if (typeof value === 'string') references.push(value);
    }
    const columns = Object.keys(entityFieldsSchemas[type].shape).filter(
      (key) =>
        key !== 'external_keys' &&
        !(key in serviceRelations) &&
        !(type === 'Service' && key in serviceEnvironmentSchema.shape),
    );
    const parameters = columns.map((key) =>
      ['links', 'stack'].includes(key)
        ? JSON.stringify(fields?.[key])
        : fields?.[key],
    );
    columns.push('archived_at');
    parameters.push(archivedAt);
    if (!before) {
      columns.push('id');
      parameters.push(objectId);
      await client.query(
        `INSERT INTO ${tables[type]} (${columns.join(',')}) VALUES (${parameters.map((_, i) => `$${i + 1}`).join(',')})`,
        parameters,
      );
    } else {
      parameters.push(objectId);
      await client.query(
        `UPDATE ${tables[type]} SET ${columns.map((column, i) => `${column}=$${i + 1}`).join(',')}, revision=revision+1, updated_at=clock_timestamp() WHERE id=$${parameters.length}`,
        parameters,
      );
    }
    if (type === 'Service')
      references.push(
        ...(await writeServiceRelations(client, objectId, fields, service)),
        ...(await writeConfigurations(client, objectId, configs, service)),
      );
    await client.query(
      'DELETE FROM external_keys WHERE object_type=$1 AND object_id=$2',
      [type, objectId],
    );
    for (const { key, url, environment } of externalKeys) {
      if (environment && !configs.some((c) => c.environment === environment))
        throw invalidRelation(
          ['external_keys'],
          'Ключ относится к неизвестному окружению сервиса.',
        );
      const inserted = await client.query(
        'INSERT INTO external_keys (key,object_type,object_id,url,environment) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (key) DO NOTHING RETURNING key',
        [key, type, objectId, url, environment],
      );
      if (!inserted.rowCount) {
        const existing = await externalKeyOwner(client, key);
        throw new DomainError(409, {
          code: 'EXTERNAL_KEY_CONFLICT',
          message: 'Внешний ключ уже указан у другого объекта',
          ...(existing && { existing }),
        });
      }
    }
    const after = await readEntity(client, type, objectId);
    const changed = Object.keys(after).filter(
      (key) =>
        !['revision', 'updated_at', 'created_at'].includes(key) &&
        JSON.stringify(before?.[key as keyof Entity]) !==
          JSON.stringify(after[key as keyof Entity]),
    );
    const sharedKeys = (entity: Entity | null) =>
      entity?.external_keys.filter((key) => !key.environment) ?? [];
    const scoped =
      type === 'Service' &&
      !unlink &&
      (action === 'create' || action === 'update') &&
      (!changed.includes('external_keys') ||
        JSON.stringify(sharedKeys(before)) ===
          JSON.stringify(sharedKeys(after))) &&
      (action === 'create' ||
        changed.every(
          (k) =>
            k in serviceEnvironmentSchema.shape ||
            k === 'other_environments' ||
            k === 'external_keys',
        ));
    await client.query(
      `INSERT INTO audit_events (transaction_id,object_type,object_id,action,origin,actor_kind,actor_label,comment,revision,reverted_to_revision,changed_fields,before,after,related_object_ids,actor_user_id,environment) VALUES ($1,$13,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$14,$15,$16)`,
      [
        transaction_id,
        objectId,
        action,
        context.origin,
        context.origin === 'import' ? 'system' : 'user',
        context.actor_label ?? null,
        parsed.comment ?? null,
        after.revision,
        targetRevision,
        changed,
        before ? JSON.stringify(before) : null,
        JSON.stringify(after),
        type,
        [...new Set(references)],
        context.origin === 'import' ? null : context.actor_user_id,
        scoped ? code : null,
      ],
    );
    await client.query('RELEASE SAVEPOINT write_object');
    return { before, after, changed };
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT write_object');
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === '23505'
    ) {
      if (
        'constraint' in error &&
        error.constraint === 'repositories_url_unique'
      ) {
        const {
          rows: [existing],
        } = await client.query<{
          id: string;
          slug: string;
          archived_at: Date | null;
        }>('SELECT id,slug,archived_at FROM repositories WHERE url=$1', [
          fields?.url,
        ]);
        const message = existing?.archived_at
          ? 'Этот URL занят репозиторием в архиве'
          : 'Репозиторий с таким URL уже существует';
        throw new DomainError(409, {
          code: 'REPOSITORY_URL_CONFLICT',
          message,
          issues: [{ path: ['url'], message }],
          ...(existing && {
            existing: {
              ...existing,
              object_type: 'Repository',
              archived_at: existing.archived_at?.toISOString() ?? null,
            },
          }),
        });
      }
      const conflict = await slugConflict(client, type, fields, id);
      if (conflict) throw conflict;
    }
    throw error;
  }
}

export async function listChanges(pool: Pool, input: unknown = {}) {
  const query = changesQuerySchema.parse(input);
  const values: unknown[] = [objectTypes];
  let objectParam: string | undefined;
  const conditions = [
    '(object_type = ANY($1::text[]) OR diagram_id IS NOT NULL)',
  ];
  for (const [key, operator] of [
    ['object_id', '='],
    ['object_type', '='],
    ['action', '='],
    ['origin', '='],
    ['actor_label', '='],
    ['cursor', '<'],
    ['from', '>='],
    ['to', '<='],
  ] as const) {
    const value = query[key];
    if (value !== undefined) {
      values.push(value);
      const column =
        key === 'cursor'
          ? 'seq'
          : key === 'from' || key === 'to'
            ? 'occurred_at'
            : key;
      const param = `$${values.length}`;
      if (key !== 'object_id') {
        if (key === 'object_type' && objectParam) {
          conditions.push(
            `(object_type=${param} OR (diagram_id IS NOT NULL AND EXISTS(SELECT 1 FROM catalog_objects c WHERE c.id=${objectParam} AND c.object_type=${param})))`,
          );
        } else conditions.push(`${column} ${operator} ${param}`);
        continue;
      }
      objectParam = param;
      const own = `(object_id=${param} OR diagram_id IN (SELECT id FROM diagrams WHERE object_id=${param}))`;
      const incoming = `(object_id<>${param} AND ${param}::uuid=ANY(related_object_ids))`;
      conditions.push(
        query.scope === 'own'
          ? own
          : query.scope === 'incoming'
            ? incoming
            : `(${own} OR ${incoming})`,
      );
    }
  }
  if (query.environment) {
    values.push(query.environment);
    const env = `$${values.length}`;
    const source = `(environment IS NULL OR environment=${env})`;
    if (objectParam && query.scope !== 'own') {
      // Для входящих зависимостей учитываем среду цели. Одинаковые строки
      // до и после изменения исключаются, в том числе при смене основной среды.
      conditions.push(`CASE WHEN object_type='Service' AND object_id<>${objectParam}
        AND EXISTS(SELECT 1 FROM services WHERE id=${objectParam})
        THEN EXISTS(
          SELECT 1 FROM (VALUES (audit_events.before),(audit_events.after)) snapshots(s)
          CROSS JOIN LATERAL jsonb_array_elements(jsonb_build_array(s)||coalesce(s->'other_environments','[]')) cfg
          CROSS JOIN LATERAL jsonb_array_elements(cfg->'dependencies') dep
          WHERE dep->>'depends_on_service_id'=${objectParam}::uuid::text
          AND coalesce(dep->>'target_environment',cfg->>'environment','production')=${env}
          GROUP BY coalesce(cfg->>'environment','production'),dep HAVING count(*)=1
        ) ELSE ${source} END`);
    } else conditions.push(source);
  }
  values.push(query.limit + 1);
  const result = await pool.query(
    `SELECT audit_events.*, (SELECT d.object_id FROM diagrams d WHERE d.id=audit_events.diagram_id) AS owner_id,
      (SELECT c.name FROM diagrams d JOIN catalog_objects c ON c.id=d.object_id WHERE d.id=audit_events.diagram_id) AS owner_name FROM audit_events WHERE ${conditions.join(' AND ')} ORDER BY seq DESC LIMIT $${values.length}`,
    values,
  );
  const items = result.rows
    .slice(0, query.limit)
    .map(({ owner_id, owner_name, ...row }) =>
      parseStored(catalogEventSchema, {
        ...row,
        ...(row.object_type === 'Service' &&
          !row.after.environment && {
            changed_fields: row.changed_fields.map((key: string) =>
              key === 'links' ? 'environment_links' : key,
            ),
          }),
        ...(row.diagram_id ? { owner_id, owner_name } : {}),
        seq: String(row.seq),
        occurred_at: row.occurred_at.toISOString(),
      }),
    );
  return {
    items,
    next_cursor:
      result.rows.length > query.limit ? items[items.length - 1].seq : null,
  };
}
export async function getEntityHistory(
  pool: Pool,
  type: ObjectType,
  id: unknown,
  input: unknown = {},
) {
  const objectId = uuidSchema.parse(id);
  const query = historyQuerySchema.parse(input);
  await getEntity(pool, type, objectId);
  return listChanges(pool, { ...query, object_id: objectId });
}

export async function getRelations(
  pool: Connection,
  rawType: unknown,
  rawId: unknown,
) {
  const type = objectTypeSchema.parse(rawType);
  const id = uuidSchema.parse(rawId);
  const object = await getEntity(pool, type, id);
  return getEntityRelations(pool, type, object);
}

export async function getEntityRelations(
  pool: Connection,
  type: ObjectType,
  object: Entity,
) {
  const { id } = object;
  const result = await pool.query(
    `SELECT e.*, s.name AS source_name, s.slug AS source_slug, s.archived_at AS source_archived_at, t.name AS target_name, t.slug AS target_slug, t.archived_at AS target_archived_at FROM graph_edges e JOIN catalog_objects s ON s.object_type=e.source_type AND s.id=e.source_id JOIN catalog_objects t ON t.object_type=e.target_type AND t.id=e.target_id WHERE (e.source_type=$1 AND e.source_id=$2) OR (e.target_type=$1 AND e.target_id=$2) ORDER BY e.relation_type,s.name,t.name,e.source_id,e.target_id,e.environment,e.target_environment`,
    [type, id],
  );
  const relations = result.rows.map((row) => ({
    ...row,
    source_archived_at: row.source_archived_at?.toISOString() ?? null,
    target_archived_at: row.target_archived_at?.toISOString() ?? null,
  })) as {
    relation_type: string;
    environment: string | null;
    target_environment: string | null;
    source_type: ObjectType;
    source_id: string;
    target_type: ObjectType;
    target_id: string;
    source_name: string;
    source_slug: string;
    source_archived_at: string | null;
    target_name: string;
    target_slug: string;
    target_archived_at: string | null;
    required: boolean | null;
    purpose: string | null;
    protocol: string | null;
    runtime: string | null;
  }[];
  let inheritedFrom:
    | (Pick<OwnerSourceRow, 'id' | 'name' | 'slug'> &
        Pick<OwnerSource, 'object_type'>)
    | null = null;
  let owner: string | null =
    'owner_team_id' in object ? object.owner_team_id : null;
  const source = ownerSource(type, object);
  if (source && !owner) {
    const {
      rows: [parent],
    } = await pool.query<OwnerSourceRow>(
      `SELECT id,name,slug,owner_team_id FROM ${tables[source.object_type]} WHERE id=$1`,
      [source.id],
    );
    if (parent?.owner_team_id) {
      const { owner_team_id, ...reference } = parent;
      owner = owner_team_id;
      inheritedFrom = { ...reference, object_type: source.object_type };
    }
  }
  const responsible = await pool.query(
    'SELECT id,name,slug,archived_at FROM teams WHERE id = ANY($1::uuid[])',
    [[owner].filter(Boolean)],
  );
  const team = (id: string | null) =>
    responsible.rows.find((row) => row.id === id) as
      | { id: string; name: string; slug: string; archived_at: Date | null }
      | undefined;
  const describe = (id: string | null) => {
    const value = team(id);
    return value
      ? { ...value, archived_at: value.archived_at?.toISOString() ?? null }
      : null;
  };
  return {
    incoming: relations.filter(
      (row) => row.target_type === type && row.target_id === id,
    ),
    outgoing: relations.filter(
      (row) => row.source_type === type && row.source_id === id,
    ),
    responsibility: {
      owner: describe(owner),
      inherited_from: inheritedFrom,
    },
  };
}

export async function relationOptions(
  pool: Pool,
  types: readonly ObjectType[],
  ids: readonly string[] = [],
) {
  const result = await pool.query(
    `SELECT object_type,id,name,slug,archived_at,CASE WHEN object_type='Service' THEN ARRAY(SELECT environment FROM service_environments se WHERE se.service_id=c.id) END environments FROM catalog_objects c WHERE archived_at IS NULL AND (object_type=ANY($1::text[]) OR id=ANY($2::uuid[])) ORDER BY name,id`,
    [types, ids],
  );
  return result.rows.map((row) => ({
    object_type: row.object_type as ObjectType,
    environments: row.environments as string[] | null,
    id: row.id as string,
    name: row.name as string,
    slug: row.slug as string,
    archived_at: (row.archived_at?.toISOString() as string | undefined) ?? null,
  }));
}
export type RelationOptions = Awaited<ReturnType<typeof relationOptions>>;
export type Relations = Awaited<ReturnType<typeof getRelations>>;

export async function getEntityRelationOptions(pool: Pool, type: ObjectType) {
  const fields = entityFieldsSchemas[type].shape;
  const targets: ObjectType[] = [];
  if ('owner_team_id' in fields) targets.push('Team');
  if ('organization_id' in fields || 'customer_organization_id' in fields)
    targets.push('Organization');
  if ('hosting_id' in fields) targets.push('Hosting');
  if (type === 'DataResource') targets.push('Host', 'KubernetesCluster');
  if (type === 'Service') {
    targets.push(
      'Product',
      'Environment',
      ...serviceRelationFields.map((field) => serviceRelations[field].target),
    );
  }
  return targets.length ? relationOptions(pool, targets) : [];
}

export type ListSummary = {
  relations: number;
  hosts: number;
  organization: {
    name: string;
    slug: string;
    archived_at: string | null;
  } | null;
  responsibility: Relations['responsibility'];
};

// Сводка только для текущей страницы: число запросов не растёт с числом строк.
export async function getListSummaries(
  pool: Pool,
  type: ObjectType,
  items: Entity[],
): Promise<Record<string, ListSummary>> {
  objectTypeSchema.parse(type);
  if (!items.length) return {};
  const ids = items.map((item) => uuidSchema.parse(item.id));
  const counts = await pool.query<{
    id: string;
    relations: number;
    hosts: number;
  }>(
    `SELECT c.id, count(e.source_id)::int AS relations,
      count(e.source_id) FILTER (WHERE e.relation_type='hosted_in' AND e.target_id=c.id AND e.source_type='Host')::int AS hosts
    FROM catalog_objects c LEFT JOIN graph_edges e
      ON (e.source_type=c.object_type AND e.source_id=c.id AND (e.environment IS NULL OR e.environment=($3::jsonb->>c.id::text)))
      OR (e.target_type=c.object_type AND e.target_id=c.id AND (e.target_environment IS NULL OR e.target_environment=($3::jsonb->>c.id::text)))
    WHERE c.object_type=$1 AND c.id=ANY($2::uuid[]) GROUP BY c.id`,
    [
      type,
      ids,
      Object.fromEntries(
        items.map((item) => [
          item.id,
          'environment' in item ? item.environment : null,
        ]),
      ),
    ],
  );
  const parentType = type === 'Service' ? 'Product' : 'Hosting';
  const parentIds = items.flatMap((item) => ownerSource(type, item)?.id ?? []);
  const parents = parentIds.length
    ? (
        await pool.query<OwnerSourceRow>(
          `SELECT id,name,slug,owner_team_id FROM ${tables[parentType]} WHERE id=ANY($1::uuid[])`,
          [parentIds],
        )
      ).rows
    : [];
  const teamIds = [...items, ...parents].flatMap((item) =>
    'owner_team_id' in item
      ? [item.owner_team_id].filter((id): id is string => !!id)
      : [],
  );
  const teams = teamIds.length
    ? (
        await pool.query<{
          id: string;
          name: string;
          slug: string;
          archived_at: Date | null;
        }>(
          'SELECT id,name,slug,archived_at FROM teams WHERE id=ANY($1::uuid[])',
          [teamIds],
        )
      ).rows
    : [];
  const organizationId = (item: Entity) =>
    'customer_organization_id' in item
      ? item.customer_organization_id
      : 'organization_id' in item
        ? item.organization_id
        : null;
  const organizationIds = items.flatMap((item) => organizationId(item) ?? []);
  const organizations = new Map(
    organizationIds.length
      ? (await relationOptions(pool, [], organizationIds)).map((row) => [
          row.id,
          row,
        ])
      : [],
  );
  const describe = (id: string | null) => {
    const team = teams.find((team) => team.id === id);
    return team
      ? { ...team, archived_at: team.archived_at?.toISOString() ?? null }
      : null;
  };
  return Object.fromEntries(
    items.map((item) => {
      const parentId = ownerSource(type, item)?.id;
      const parent = parents.find((parent) => parent.id === parentId);
      const inherited =
        parent?.owner_team_id && 'owner_team_id' in item && !item.owner_team_id
          ? parent
          : null;
      const source = inherited ?? item;
      const owner = 'owner_team_id' in source ? source.owner_team_id : null;
      const count = counts.rows.find((row) => row.id === item.id);
      return [
        item.id,
        {
          relations: count?.relations ?? 0,
          hosts: count?.hosts ?? 0,
          organization: organizations.get(organizationId(item) ?? '') ?? null,
          responsibility: {
            owner: describe(owner),
            inherited_from: inherited
              ? {
                  id: inherited.id,
                  name: inherited.name,
                  slug: inherited.slug,
                  object_type: parentType,
                }
              : null,
          },
        },
      ];
    }),
  );
}

async function unlinkSource(
  client: PoolClient,
  type: ObjectType,
  id: string,
  targets: Set<string>,
  context: WriteContext & { transaction_id: string },
) {
  const source = await readEntity(client, type, id);
  await persistObject(
    client,
    type,
    id,
    'update',
    {
      ...editableFields(type, source),
      expected_revision: source.revision,
      comment: 'Удаление связей при архивировании',
    },
    context,
    targets,
  );
}

export async function cleanArchivedRelations(client: PoolClient) {
  const sources = await client.query<{
    source_type: ObjectType;
    source_id: string;
    targets: string[];
  }>(`
 SELECT e.source_type,e.source_id,array_agg(e.target_id) AS targets FROM graph_edges e
 JOIN catalog_objects s ON s.id=e.source_id AND s.object_type=e.source_type
 JOIN catalog_objects t ON t.id=e.target_id AND t.object_type=e.target_type
 WHERE s.archived_at IS NOT NULL OR t.archived_at IS NOT NULL
 GROUP BY e.source_type,e.source_id ORDER BY e.source_type,e.source_id`);
  const transaction_id = randomUUID();
  for (const row of sources.rows)
    await unlinkSource(
      client,
      row.source_type,
      row.source_id,
      new Set(row.targets),
      { origin: 'import', actor_label: cleanupActor, transaction_id },
    );
}
