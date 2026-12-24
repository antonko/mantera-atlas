import { z } from 'zod';
import type { Entity } from './catalog-schema';
import { validationCorrections } from './validation';

z.config(z.locales.ru());

export const objectTypes = [
  'Hosting',
  'Team',
  'Organization',
  'Environment',
  'Product',
  'Service',
  'Host',
  'Repository',
  'KubernetesCluster',
  'DataResource',
  'ExternalSystem',
] as const;
export const objectTypeSchema = z.enum(objectTypes);

export const lifecycles = ['planned', 'active', 'deprecated'] as const;
export const criticalities = ['low', 'medium', 'high', 'critical'] as const;
export const origins = ['web', 'mcp', 'import', 'chat'] as const;
export const actions = [
  'create',
  'update',
  'archive',
  'restore',
  'revert',
] as const;
export const slugSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    'Используйте строчные латинские буквы, цифры и дефис',
  );
// format: uuid достаточно клиентам MCP; regex Zod повторялся бы в каждом поле схемы.
export const uuidSchema = z.uuid().meta({ pattern: undefined });
export const safeUrlSchema = z
  .url({ protocol: /^https?$/ })
  .max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'URL не должен содержать логин и пароль')
  .describe('Только http/https, без логина и пароля');
const nullableText = (max: number) => z.string().trim().max(max).nullable();
export const linkSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  url: safeUrlSchema,
});
export const externalKeySchema = z
  .string()
  .trim()
  .min(1, 'Укажите внешний ключ')
  .refine(
    (value) => !value.includes('\0') && !/[\r\n]/.test(value),
    'Внешний ключ должен быть одной строкой без нулевых символов',
  )
  .refine(
    (value) => new TextEncoder().encode(value).length <= 2400,
    'Внешний ключ не должен превышать 2400 байт',
  );
export const archiveFilterSchema = z
  .enum(['active', 'archived', 'all'])
  .default('active')
  .describe(
    'Без архивных (active) по умолчанию, только архивные (archived) или все записи (all).',
  );
export const externalKeysQuerySchema = z.strictObject({
  archive: archiveFilterSchema,
  keys: z
    .array(externalKeySchema)
    .min(1)
    .max(100)
    .refine(
      (keys) => new Set(keys).size === keys.length,
      'Ключи не должны повторяться',
    ),
});
export const externalKeyLimit = 50;
const externalKeyEntrySchema = z.strictObject({
  environment: slugSchema.optional(),
  key: externalKeySchema,
  url: safeUrlSchema.nullable().default(null),
});
export const hostingKinds = ['cloud-rental', 'owned'] as const;
const hostingKindSchema = z.enum(hostingKinds, 'Выберите тип площадки');
export const hostingFieldsSchema = z.strictObject({
  name: z.string().trim().min(1, 'Укажите название').max(200),
  slug: slugSchema.optional().register(validationCorrections, {
    suggest: (value) =>
      typeof value === 'string'
        ? value.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
        : undefined,
  }),
  description: nullableText(20000).default(null),
  needs_attention: z.boolean().default(false),
  attention_note: nullableText(2000)
    .overwrite((value) => value || null)
    .default(null),
  provider: z
    .string()
    .trim()
    .min(1, 'Укажите провайдера или инфраструктуру')
    .max(200),
  hosting_kind: hostingKindSchema.nullable().default(null),
  owner_team_id: uuidSchema.nullable().default(null),
  hosting_identifier: nullableText(500).default(null),
  organization_id: uuidSchema.toLowerCase().nullable().default(null),
  lifecycle: z.enum(lifecycles).default('active'),
  criticality: z.enum(criticalities).nullable().default(null),
  links: z.array(linkSchema).max(50).default([]),
  external_keys: z
    .array(externalKeyEntrySchema)
    .max(externalKeyLimit)
    .default([]),
});
export const createHostingSchema = hostingFieldsSchema.extend({
  hosting_kind: hostingKindSchema,
  comment: nullableText(2000).optional(),
});
export const revisionSchema = z.number().int().positive();
export const attentionUpdateFields = {
  needs_attention: hostingFieldsSchema.shape.needs_attention
    .removeDefault()
    .optional(),
  attention_note: hostingFieldsSchema.shape.attention_note
    .removeDefault()
    .optional(),
};
export const updateHostingSchema = createHostingSchema.extend({
  hosting_kind: hostingKindSchema.optional(),
  ...attentionUpdateFields,
  external_keys: hostingFieldsSchema.shape.external_keys
    .removeDefault()
    .optional(),
  expected_revision: revisionSchema,
});
export const operationSchema = z.strictObject({
  expected_revision: revisionSchema,
  comment: nullableText(2000).optional(),
});
export const archiveSchema = operationSchema.extend({
  plan_id: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});
export const revertSchema = operationSchema.extend({
  target_revision: revisionSchema,
});
export const hostingSchema = hostingFieldsSchema.extend({
  id: uuidSchema,
  slug: slugSchema,
  revision: revisionSchema,
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
  archived_at: z.iso.datetime().nullable(),
});
export const listQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(50),
});
export const historyQuerySchema = z.strictObject({
  environment: slugSchema.optional(),
  scope: z.enum(['all', 'own', 'incoming']).default('all'),
  cursor: z
    .string()
    .regex(/^\d{1,19}$/)
    .refine((value) => {
      try {
        return BigInt(value) <= 9223372036854775807n;
      } catch {
        return false;
      }
    }, 'Некорректный курсор')
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const changesQuerySchema = historyQuerySchema
  .extend({
    object_id: uuidSchema.optional(),
    object_type: objectTypeSchema.optional(),
    action: z.enum(actions).optional(),
    origin: z.enum(origins).optional(),
    actor_label: z.string().max(200).optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
  })
  .refine(
    (value) =>
      !value.from ||
      !value.to ||
      Date.parse(value.from) <= Date.parse(value.to),
    'Начало периода позже окончания',
  );
export const eventSchema = z.strictObject({
  environment: slugSchema.nullable().optional(),
  event_id: uuidSchema,
  seq: z.string(),
  occurred_at: z.iso.datetime(),
  transaction_id: uuidSchema,
  object_type: z.literal('Hosting'),
  object_id: uuidSchema,
  diagram_id: uuidSchema.nullable(),
  related_object_ids: z.array(uuidSchema),
  action: z.enum(actions),
  origin: z.enum(origins),
  actor_kind: z.enum(['system', 'user']),
  actor_user_id: uuidSchema.nullable(),
  actor_label: z.string().nullable(),
  comment: z.string().nullable(),
  revision: revisionSchema,
  reverted_to_revision: revisionSchema.nullable(),
  changed_fields: z.array(z.string()),
  before: hostingSchema.nullable(),
  after: hostingSchema,
});
export const hostingListSchema = z.strictObject({
  items: z.array(hostingSchema),
  total: z.number().int(),
  page: z.number().int(),
  page_size: z.number().int(),
});
export const historyListSchema = z.strictObject({
  items: z.array(eventSchema),
  next_cursor: z.string().nullable(),
});
export const errorSchema = z.strictObject({
  error: z.strictObject({
    code: z.string(),
    message: z.string(),
    issues: z
      .array(
        z.strictObject({
          path: z.array(z.union([z.string(), z.number()])),
          message: z.string(),
        }),
      )
      .optional(),
    current: hostingSchema.optional(),
    existing: z
      .strictObject({
        id: uuidSchema,
        object_type: objectTypeSchema.optional(),
        slug: slugSchema,
        archived_at: z.iso.datetime().nullable(),
      })
      .optional(),
  }),
});
export type Hosting = z.infer<typeof hostingSchema>;
export type HostingFields = z.infer<typeof hostingFieldsSchema>;
export type AuditEvent = z.infer<typeof eventSchema>;
export type DomainErrorBody = Omit<
  z.infer<typeof errorSchema>['error'],
  'current'
> & { current?: Entity; plan?: Record<string, unknown> };
