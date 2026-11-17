import { z } from 'zod';
import type { Entity } from './catalog-schema';

z.config(z.locales.ru());

export const providers = [
  'yandex-cloud',
  'selectel',
  'timeweb',
  'other',
] as const;
export const lifecycles = ['planned', 'active', 'deprecated'] as const;
export const criticalities = ['low', 'medium', 'high', 'critical'] as const;
export const activeOrigins = ['web', 'mcp', 'import'] as const;
export const origins = ['web', 'api', 'mcp', 'import'] as const;
export const actions = [
  'create',
  'update',
  'archive',
  'restore',
  'revert',
] as const;
export const systems = [
  'gitlab',
  'argocd',
  'kubernetes',
  ...providers,
] as const;
export const bindingKinds = [
  'project',
  'Application',
  'Deployment',
  'StatefulSet',
  'account',
  'cloud',
  'vm',
  'cluster',
  'database',
  'bucket',
] as const;
export const slugSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    'Используйте строчные латинские буквы, цифры и дефис',
  );
export const uuidSchema = z.uuid();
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
export const bindingSchema = z
  .strictObject({
    system: z.enum(systems),
    kind: z.enum(bindingKinds).nullable().default(null),
    scope: z.string().trim().min(1).max(500).nullable().default(null),
    external_id: z.string().trim().min(1).max(500),
    url: safeUrlSchema.nullable().default(null),
  })
  .superRefine((value, ctx) => {
    const kinds =
      value.system === 'gitlab'
        ? ['project']
        : value.system === 'argocd'
          ? ['Application']
          : value.system === 'kubernetes'
            ? ['Deployment', 'StatefulSet']
            : ['account', 'cloud', 'vm', 'cluster', 'database', 'bucket'];
    if (value.kind && !kinds.includes(value.kind))
      ctx.addIssue({
        code: 'custom',
        path: ['kind'],
        message: 'Вид привязки не соответствует системе',
      });
    if (
      value.system === 'kubernetes' &&
      !/^[^/\s]+\/[^/\s]+$/.test(value.scope ?? '')
    )
      ctx.addIssue({
        code: 'custom',
        path: ['scope'],
        message: 'Укажите кластер/namespace',
      });
    if (value.system === 'argocd' && !value.scope?.trim())
      ctx.addIssue({
        code: 'custom',
        path: ['scope'],
        message: 'Укажите имя инстанса Argo CD',
      });
  });
export const accountFieldsSchema = z.strictObject({
  name: z.string().trim().min(1, 'Укажите название').max(200),
  slug: slugSchema.optional(),
  description: nullableText(20000).default(null),
  provider: z.enum(providers),
  owner_team_id: uuidSchema.nullable().default(null),
  operator_team_id: uuidSchema.nullable().default(null),
  account_identifier: nullableText(500).default(null),
  billing_entity: nullableText(500).default(null),
  lifecycle: z.enum(lifecycles).default('active'),
  criticality: z.enum(criticalities).nullable().default(null),
  tags: z
    .array(z.string().trim().pipe(slugSchema))
    .max(20)
    .refine(
      (tags) => new Set(tags).size === tags.length,
      'Теги не должны повторяться',
    )
    .default([]),
  links: z.array(linkSchema).max(50).default([]),
  external_bindings: z.array(bindingSchema).max(50).default([]),
});
export const createAccountSchema = accountFieldsSchema.extend({
  comment: nullableText(2000).optional(),
});
export const revisionSchema = z.number().int().positive();
export const updateAccountSchema = createAccountSchema.extend({
  expected_revision: revisionSchema,
});
export const operationSchema = z.strictObject({
  expected_revision: revisionSchema,
  comment: nullableText(2000).optional(),
});
export const revertSchema = operationSchema.extend({
  target_revision: revisionSchema,
});
export const accountSchema = accountFieldsSchema.extend({
  id: uuidSchema,
  slug: slugSchema,
  revision: revisionSchema,
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
  archived_at: z.iso.datetime().nullable(),
  external_bindings: z.array(bindingSchema.extend({ id: uuidSchema })),
});
export const listQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});
export const historyQuerySchema = z.strictObject({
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
    object_type: z.enum(['CloudAccount', 'Team', 'Host']).optional(),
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
  event_id: uuidSchema,
  seq: z.string(),
  occurred_at: z.iso.datetime(),
  transaction_id: uuidSchema,
  object_type: z.literal('CloudAccount'),
  object_id: uuidSchema,
  diagram_id: uuidSchema.nullable(),
  related_object_ids: z.array(uuidSchema),
  action: z.enum(actions),
  origin: z.enum(origins),
  actor_kind: z.enum(['anonymous', 'agent', 'system']),
  actor_label: z.string().nullable(),
  comment: z.string().nullable(),
  revision: revisionSchema,
  reverted_to_revision: revisionSchema.nullable(),
  changed_fields: z.array(z.string()),
  before: accountSchema.nullable(),
  after: accountSchema,
});
export const accountListSchema = z.strictObject({
  items: z.array(accountSchema),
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
    current: accountSchema.optional(),
    existing: z
      .strictObject({
        id: uuidSchema,
        object_type: z.enum(['CloudAccount', 'Team', 'Host']).optional(),
        slug: slugSchema,
        archived_at: z.iso.datetime().nullable(),
      })
      .optional(),
  }),
});
export type CloudAccount = z.infer<typeof accountSchema>;
export type AccountFields = z.infer<typeof accountFieldsSchema>;
export type AuditEvent = z.infer<typeof eventSchema>;
export type DomainErrorBody = Omit<
  z.infer<typeof errorSchema>['error'],
  'current'
> & { current?: Entity };
