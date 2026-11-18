import { z } from 'zod';
import {
  accountFieldsSchema,
  accountSchema,
  createAccountSchema,
  criticalities,
  eventSchema,
  listQuerySchema,
  objectTypeSchema,
  revisionSchema,
  safeUrlSchema,
  slugSchema,
  updateAccountSchema,
  uuidSchema,
} from './cloud-account-schema';

export { objectTypeSchema, objectTypes } from './cloud-account-schema';
export type ObjectType = z.infer<typeof objectTypeSchema>;
export const hostKinds = ['vm', 'bare-metal'] as const;
const common = accountFieldsSchema.omit({
  provider: true,
  account_identifier: true,
  billing_entity: true,
  owner_team_id: true,
});
export const stackSchema = z
  .array(
    z.strictObject({
      name: slugSchema,
      version: z.string().trim().min(1).max(50),
    }),
  )
  .max(50)
  .refine(
    (items) => new Set(items.map((item) => item.name)).size === items.length,
    'Компоненты стека не должны повторяться',
  );
// URL разбирает и канонизирует IPv6, включая сокращения и регистр.
export function normalizeIp(value: string) {
  if (z.ipv6().safeParse(value).success)
    return new URL(`http://[${value}]/`).hostname.slice(1, -1);
  return value;
}
export const ipAddressesSchema = z
  .array(z.union([z.ipv4(), z.ipv6()]).transform(normalizeIp))
  .max(100)
  .refine(
    (items) => new Set(items).size === items.length,
    'IP-адреса не должны повторяться',
  );
export const teamFieldsSchema = common
  .omit({ lifecycle: true, criticality: true })
  .extend({
    contact: z.string().trim().max(500).nullable().default(null),
  });
export const hostFieldsSchema = common.extend({
  kind: z.enum(hostKinds).nullable().default(null),
  hostname: z.string().trim().max(500).nullable().default(null),
  ip_addresses: ipAddressesSchema.default([]),
  stack: stackSchema.default([]),
  cloud_scope: z.string().trim().max(2000).nullable().default(null),
  cloud_account_id: uuidSchema.nullable().default(null),
  owner_team_id: uuidSchema.nullable().default(null),
});
export const repositoryKinds = [
  'application',
  'infrastructure',
  'gitops',
] as const;
export const repositoryFieldsSchema = common
  .omit({ criticality: true })
  .extend({
    url: safeUrlSchema
      .trim()
      .refine(
        (value) => !/[?#]/.test(value),
        'Укажите URL без параметров и фрагмента',
      )
      .overwrite((value) => {
        if (!URL.canParse(value)) return value;
        const url = new URL(value);
        return url.origin + url.pathname.replace(/(?:\/|\.git)+$/, '');
      }),
    kind: z.enum(repositoryKinds).nullable().default(null),
    default_branch: z.string().trim().max(250).nullable().default(null),
  });
const metadata = accountSchema.pick({
  id: true,
  slug: true,
  revision: true,
  created_at: true,
  updated_at: true,
  archived_at: true,
});
export const teamSchema = teamFieldsSchema.extend(metadata.shape).extend({
  lifecycle: z.literal('active').default('active'),
  criticality: z.null().default(null),
});
export const hostSchema = hostFieldsSchema.extend(metadata.shape);
export const repositorySchema = repositoryFieldsSchema
  .extend(metadata.shape)
  .extend({
    criticality: z.null().default(null),
  });
export const entitySchema = z.union([
  accountSchema,
  teamSchema,
  hostSchema,
  repositorySchema,
]);
export type Team = z.infer<typeof teamSchema>;
export type Host = z.infer<typeof hostSchema>;
export type Entity = z.infer<typeof entitySchema>;
export const createTeamSchema = teamFieldsSchema.extend({
  comment: z.string().trim().max(2000).nullable().optional(),
});
export const createHostSchema = hostFieldsSchema.extend({
  comment: z.string().trim().max(2000).nullable().optional(),
});
export const createRepositorySchema = repositoryFieldsSchema.extend({
  comment: createAccountSchema.shape.comment,
});
export const updateRepositorySchema = createRepositorySchema.extend({
  external_keys: updateAccountSchema.shape.external_keys,
  expected_revision: revisionSchema,
});
export const updateTeamSchema = createTeamSchema.extend({
  external_keys: updateAccountSchema.shape.external_keys,
  expected_revision: revisionSchema,
});
export const updateHostSchema = createHostSchema.extend({
  external_keys: updateAccountSchema.shape.external_keys,
  expected_revision: revisionSchema,
});
export const catalogEventSchema = eventSchema.extend({
  object_type: objectTypeSchema,
  before: entitySchema.nullable(),
  after: entitySchema,
});
export type CatalogEvent = z.infer<typeof catalogEventSchema>;
const filters = listQuerySchema.extend({
  q: z.string().trim().max(500).optional(),
  archive: z.enum(['all', 'active', 'archived']).default('all'),
});
export const teamQuerySchema = filters;
export const hostQuerySchema = filters.extend({
  kind: z.enum(hostKinds).optional(),
  lifecycle: hostFieldsSchema.shape.lifecycle.removeDefault().optional(),
  criticality: z.enum(criticalities).optional(),
  cloud_account_id: uuidSchema.optional(),
  owner_team_id: uuidSchema.optional(),
});
export const repositoryQuerySchema = filters.extend({
  kind: z.enum(repositoryKinds).optional(),
});
export const entityQuerySchemas = {
  CloudAccount: listQuerySchema,
  Team: teamQuerySchema,
  Host: hostQuerySchema,
  Repository: repositoryQuerySchema,
};
export const entityFieldsSchemas = {
  CloudAccount: accountFieldsSchema,
  Team: teamFieldsSchema,
  Host: hostFieldsSchema,
  Repository: repositoryFieldsSchema,
};
export const entitySchemas = {
  CloudAccount: accountSchema,
  Team: teamSchema,
  Host: hostSchema,
  Repository: repositorySchema,
};
export const createSchemas = {
  CloudAccount: createAccountSchema,
  Team: createTeamSchema,
  Host: createHostSchema,
  Repository: createRepositorySchema,
};
export const updateSchemas = {
  CloudAccount: updateAccountSchema,
  Team: updateTeamSchema,
  Host: updateHostSchema,
  Repository: updateRepositorySchema,
};
export const entityPaths = {
  CloudAccount: '/infrastructure',
  Team: '/teams',
  Host: '/hosts',
  Repository: '/repositories',
};
export const entityLabels = {
  CloudAccount: 'Облачный аккаунт',
  Team: 'Команда',
  Host: 'Сервер',
  Repository: 'Репозиторий',
};
