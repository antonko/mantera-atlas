import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import {
  type AccountFields,
  accountFieldsSchema,
  accountSchema,
  type CloudAccount,
  changesQuerySchema,
  createAccountSchema,
  eventSchema,
  historyQuerySchema,
  listQuerySchema,
  operationSchema,
  origins,
  revertSchema,
  slugSchema,
  updateAccountSchema,
  uuidSchema,
} from './cloud-account-schema';
import { DomainError } from './errors';

type Connection = Pool | PoolClient;
const contextSchema = z.strictObject({
  origin: z.enum(origins),
  actor_label: z.string().trim().max(200).nullable().optional(),
});
type WriteContext = z.input<typeof contextSchema>;
const missing = () =>
  new DomainError(404, {
    code: 'NOT_FOUND',
    message: 'Аккаунт или версия не найдены',
  });
const bindingKey = (binding: AccountFields['external_bindings'][number]) =>
  JSON.stringify([
    binding.system,
    binding.kind,
    binding.scope,
    binding.external_id,
  ]);

function generatedSlug(name: string) {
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

async function readAccount(
  connection: Connection,
  id: string,
  lock = false,
): Promise<CloudAccount> {
  if (lock)
    await connection.query(
      'SELECT id FROM cloud_accounts WHERE id=$1 FOR UPDATE',
      [id],
    );
  const result = await connection.query(
    `SELECT c.*, COALESCE((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'system', b.system, 'kind', b.kind, 'scope', b.scope, 'external_id', b.external_id, 'url', b.url) ORDER BY b.id) FROM external_bindings b WHERE b.object_type = 'CloudAccount' AND b.object_id = c.id), '[]'::jsonb) AS external_bindings FROM cloud_accounts c WHERE c.id = $1 `,
    [id],
  );
  const row = result.rows[0];
  if (!row) throw missing();
  return accountSchema.parse({
    ...row,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    archived_at: row.archived_at?.toISOString() ?? null,
    external_bindings: row.external_bindings,
  });
}
export async function getCloudAccount(pool: Pool, id: unknown) {
  return readAccount(pool, uuidSchema.parse(id));
}
export async function getCloudAccountBySlug(pool: Pool, slug: unknown) {
  const result = await pool.query(
    'SELECT id FROM cloud_accounts WHERE slug = $1',
    [slugSchema.parse(slug)],
  );
  if (!result.rows[0]) throw missing();
  return getCloudAccount(pool, result.rows[0].id);
}
export async function listCloudAccounts(pool: Pool, input: unknown = {}) {
  const query = listQuerySchema.parse(input);
  const values: unknown[] = [];
  const conditions: string[] = [];
  if (query.q) {
    values.push(query.q);
    conditions.push(
      `(strpos(lower(name), lower($${values.length})) > 0 OR strpos(slug, lower($${values.length})) > 0)`,
    );
  }
  if (query.provider) {
    values.push(query.provider);
    conditions.push(`provider = $${values.length}`);
  }
  if (query.archived !== 'all')
    conditions.push(
      `archived_at IS ${query.archived === 'active' ? '' : 'NOT '}NULL`,
    );
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = await pool.query(
    `SELECT count(*)::int AS count FROM cloud_accounts ${where}`,
    values,
  );
  const rows = await pool.query(
    `SELECT id FROM cloud_accounts ${where} ORDER BY name, id LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, query.page_size, (query.page - 1) * query.page_size],
  );
  const items: CloudAccount[] = [];
  for (const row of rows.rows) items.push(await readAccount(pool, row.id));
  return {
    items,
    total: total.rows[0].count as number,
    page: query.page,
    page_size: query.page_size,
  };
}

async function uniqueConflict(
  pool: Connection,
  fields: AccountFields | undefined,
  currentId: string | null,
) {
  if (fields?.slug) {
    const found = await pool.query(
      'SELECT id, slug, archived_at FROM cloud_accounts WHERE slug = $1 AND id IS DISTINCT FROM $2::uuid',
      [fields.slug, currentId],
    );
    if (found.rows[0])
      return new DomainError(409, {
        code: 'SLUG_CONFLICT',
        message: found.rows[0].archived_at
          ? 'Этот slug занят аккаунтом в архиве'
          : 'Этот slug уже занят',
        existing: {
          ...found.rows[0],
          archived_at: found.rows[0].archived_at?.toISOString() ?? null,
        },
      });
  }
  for (const binding of fields?.external_bindings ?? []) {
    const found = await pool.query(
      `SELECT c.id, c.slug, c.archived_at FROM external_bindings b JOIN cloud_accounts c ON c.id = b.object_id WHERE b.system = $1 AND b.kind IS NOT DISTINCT FROM $2 AND b.scope IS NOT DISTINCT FROM $3 AND b.external_id = $4`,
      [binding.system, binding.kind, binding.scope, binding.external_id],
    );
    if (found.rows[0])
      return new DomainError(409, {
        code: 'BINDING_CONFLICT',
        message: 'Внешний объект уже привязан к аккаунту',
        existing: {
          ...found.rows[0],
          archived_at: found.rows[0].archived_at?.toISOString() ?? null,
        },
      });
  }
  return new DomainError(409, {
    code: 'BINDING_CONFLICT',
    message: 'Внешняя привязка повторяется в запросе',
  });
}

export async function createCloudAccount(
  pool: Pool,
  input: unknown,
  context: WriteContext,
) {
  return writeAccount(pool, null, 'create', input, context);
}
export async function updateCloudAccount(
  pool: Pool,
  id: unknown,
  input: unknown,
  context: WriteContext,
) {
  return writeAccount(pool, uuidSchema.parse(id), 'update', input, context);
}
export async function operateCloudAccount(
  pool: Pool,
  id: unknown,
  action: 'archive' | 'restore' | 'revert',
  input: unknown,
  context: WriteContext,
) {
  return writeAccount(pool, uuidSchema.parse(id), action, input, context);
}

async function writeAccount(
  pool: Pool,
  id: string | null,
  action: 'create' | 'update' | 'archive' | 'restore' | 'revert',
  input: unknown,
  rawContext: WriteContext,
) {
  const context = contextSchema.parse(rawContext);
  const parsed =
    action === 'create'
      ? createAccountSchema.parse(input)
      : action === 'update'
        ? updateAccountSchema.parse(input)
        : action === 'revert'
          ? revertSchema.parse(input)
          : operationSchema.parse(input);
  const client = await pool.connect();
  let fields: AccountFields | undefined;
  try {
    await client.query('BEGIN');
    const before = id ? await readAccount(client, id, true) : null;
    if (
      before &&
      'expected_revision' in parsed &&
      before.revision !== parsed.expected_revision
    )
      throw new DomainError(409, {
        code: 'REVISION_CONFLICT',
        message: 'Аккаунт изменён другим посетителем. Сравните версии.',
        current: before,
      });
    let archivedAt = before?.archived_at ?? null;
    let targetRevision: number | null = null;
    if (action === 'create' || action === 'update') {
      fields = accountFieldsSchema.parse(
        Object.fromEntries(
          Object.entries(parsed).filter(
            ([key]) => key !== 'comment' && key !== 'expected_revision',
          ),
        ),
      );
      fields.slug ??= before?.slug ?? generatedSlug(fields.name);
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
      fields = accountFieldsSchema.parse({
        ...editable,
        external_bindings: editable.external_bindings.map(
          ({ id: _bindingId, ...binding }) => binding,
        ),
      });
      if (action === 'archive') archivedAt = new Date().toISOString();
      if (action === 'restore') archivedAt = null;
      if (action === 'revert' && 'target_revision' in parsed) {
        targetRevision = revertSchema.parse(parsed).target_revision;
        const past = await client.query(
          'SELECT after FROM audit_events WHERE object_type = $1 AND object_id = $2 AND revision = $3',
          ['CloudAccount', id, targetRevision],
        );
        if (!past.rows[0]) throw missing();
        const snapshot = accountSchema.parse(past.rows[0].after);
        const {
          id: _pastId,
          revision: _pastRevision,
          created_at: _pastCreated,
          updated_at: _pastUpdated,
          archived_at,
          ...pastFields
        } = snapshot;
        fields = accountFieldsSchema.parse({
          ...pastFields,
          external_bindings: pastFields.external_bindings.map(
            ({ id: _bindingId, ...binding }) => binding,
          ),
        });
        archivedAt = archived_at;
      }
    }
    const keys = fields.external_bindings.map(bindingKey);
    if (new Set(keys).size !== keys.length)
      throw new DomainError(409, {
        code: 'BINDING_CONFLICT',
        message: 'Внешняя привязка повторяется в запросе',
      });
    const objectId = id ?? randomUUID();
    const parameters = [
      fields.slug,
      fields.name,
      fields.description,
      fields.lifecycle,
      fields.criticality,
      fields.tags,
      JSON.stringify(fields.links),
      fields.provider,
      archivedAt,
    ];
    if (!before)
      await client.query(
        'INSERT INTO cloud_accounts (slug,name,description,lifecycle,criticality,tags,links,provider,archived_at,id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [...parameters, objectId],
      );
    else
      await client.query(
        'UPDATE cloud_accounts SET slug=$1,name=$2,description=$3,lifecycle=$4,criticality=$5,tags=$6,links=$7,provider=$8,archived_at=$9,revision=revision+1,updated_at=clock_timestamp() WHERE id=$10',
        [...parameters, objectId],
      );
    await client.query(
      'DELETE FROM external_bindings WHERE object_type=$1 AND object_id=$2',
      ['CloudAccount', objectId],
    );
    for (const binding of fields.external_bindings) {
      const bindingId =
        before?.external_bindings.find(
          (entry) => bindingKey(entry) === bindingKey(binding),
        )?.id ?? randomUUID();
      await client.query(
        'INSERT INTO external_bindings (id,object_type,object_id,system,kind,scope,external_id,url) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          bindingId,
          'CloudAccount',
          objectId,
          binding.system,
          binding.kind,
          binding.scope,
          binding.external_id,
          binding.url,
        ],
      );
    }
    const after = await readAccount(client, objectId);
    const changed = Object.keys(after).filter(
      (key) =>
        !['revision', 'updated_at', 'created_at'].includes(key) &&
        JSON.stringify(before?.[key as keyof CloudAccount]) !==
          JSON.stringify(after[key as keyof CloudAccount]),
    );
    await client.query(
      `INSERT INTO audit_events (transaction_id,object_type,object_id,action,origin,actor_kind,actor_label,comment,revision,reverted_to_revision,changed_fields,before,after) VALUES ($1,'CloudAccount',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        randomUUID(),
        objectId,
        action,
        context.origin,
        context.origin === 'mcp'
          ? 'agent'
          : context.origin === 'import'
            ? 'system'
            : 'anonymous',
        context.actor_label ?? null,
        parsed.comment ?? null,
        after.revision,
        targetRevision,
        changed,
        before ? JSON.stringify(before) : null,
        JSON.stringify(after),
      ],
    );
    await client.query('COMMIT');
    return after;
  } catch (error) {
    await client.query('ROLLBACK');
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === '23505'
    )
      throw await uniqueConflict(client, fields, id);
    throw error;
  } finally {
    client.release();
  }
}

export async function listChanges(pool: Pool, input: unknown = {}) {
  const query = changesQuerySchema.parse(input);
  const values: unknown[] = [];
  const conditions = ["object_type = 'CloudAccount'"];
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
      conditions.push(`${column} ${operator} $${values.length}`);
    }
  }
  values.push(query.limit + 1);
  const result = await pool.query(
    `SELECT * FROM audit_events WHERE ${conditions.join(' AND ')} ORDER BY seq DESC LIMIT $${values.length}`,
    values,
  );
  const items = result.rows.slice(0, query.limit).map((row) =>
    eventSchema.parse({
      ...row,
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
export async function getCloudAccountHistory(
  pool: Pool,
  id: unknown,
  input: unknown = {},
) {
  const objectId = uuidSchema.parse(id);
  const query = historyQuerySchema.parse(input);
  await readAccount(pool, objectId);
  return listChanges(pool, { ...query, object_id: objectId });
}
