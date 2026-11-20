import { z } from 'zod';
import {
  accountFieldsSchema,
  accountSchema,
  createAccountSchema,
  criticalities,
  eventSchema,
  listQuerySchema,
  type objectTypeSchema,
  revisionSchema,
  safeUrlSchema,
  slugSchema,
  updateAccountSchema,
  uuidSchema,
} from './cloud-account-schema';

export { objectTypeSchema, objectTypes } from './cloud-account-schema';
export type ObjectType = z.infer<typeof objectTypeSchema>;
export const hostKinds = ['vm', 'bare-metal'] as const;
export const dataResourceKinds = [
  'postgres',
  'mysql',
  'clickhouse',
  'mongodb',
  'redis',
  'kafka',
  'rabbitmq',
  's3',
  'opensearch',
  'other',
] as const;
export const clusterManagementKinds = ['managed', 'self-managed'] as const;
const common = accountFieldsSchema.omit({
  provider: true,
  account_identifier: true,
  organization_id: true,
  owner_team_id: true,
});
const referenceId = accountFieldsSchema.shape.organization_id;
export const organizationLabels: Partial<Record<ObjectType, string>> = {
  CloudAccount: 'Юридический владелец',
  Team: 'Организация',
  ExternalDependency: 'Юридический владелец',
};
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
    organization_id: referenceId,
  });
export const organizationFieldsSchema = common.omit({
  lifecycle: true,
  criticality: true,
});
const ownedFields = common.extend({ owner_team_id: referenceId });
export const externalDependencyFieldsSchema = ownedFields.extend({
  organization_id: referenceId,
});
const infrastructureFieldsSchema = ownedFields.extend({
  cloud_account_id: referenceId,
  stack: stackSchema.default([]),
  cloud_scope: z.string().trim().max(2000).nullable().default(null),
});
export const hostFieldsSchema = infrastructureFieldsSchema.extend({
  kind: z.enum(hostKinds).nullable().default(null),
  hostname: z.string().trim().max(500).nullable().default(null),
  ip_addresses: ipAddressesSchema.default([]),
});
export const kubernetesClusterFieldsSchema = infrastructureFieldsSchema.extend({
  management: z.enum(clusterManagementKinds).nullable().default(null),
});
export const placementTargets = {
  cloud_account_id: 'CloudAccount',
  host_id: 'Host',
  kubernetes_cluster_id: 'KubernetesCluster',
} as const;
export const placementFields = Object.keys(
  placementTargets,
) as (keyof typeof placementTargets)[];
const dataResourceFields = infrastructureFieldsSchema.extend({
  kind: z.enum(dataResourceKinds, 'Выберите движок'),
  host_id: referenceId,
  kubernetes_cluster_id: referenceId,
});
const validPlacement = (
  fields: Pick<
    z.output<typeof dataResourceFields>,
    (typeof placementFields)[number]
  >,
) => placementFields.filter((field) => fields[field] !== null).length <= 1;
const placementIssue = {
  path: ['cloud_account_id'],
  message: 'Выберите только одно место размещения',
};
export const dataResourceFieldsSchema = dataResourceFields.refine(
  validPlacement,
  placementIssue,
);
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
export const organizationSchema = organizationFieldsSchema
  .extend(metadata.shape)
  .extend({
    lifecycle: teamSchema.shape.lifecycle,
    criticality: teamSchema.shape.criticality,
  });
export const hostSchema = hostFieldsSchema.extend(metadata.shape);
export const repositorySchema = repositoryFieldsSchema
  .extend(metadata.shape)
  .extend({
    criticality: z.null().default(null),
  });
export const externalDependencySchema = externalDependencyFieldsSchema.extend(
  metadata.shape,
);
export const kubernetesClusterSchema = kubernetesClusterFieldsSchema.extend(
  metadata.shape,
);
export const dataResourceSchema = dataResourceFieldsSchema.safeExtend(
  metadata.shape,
);
export const legacyDataResourceSchema = dataResourceFields
  .omit({ host_id: true, kubernetes_cluster_id: true })
  .extend({
    host_ids: uuidSchema.array(),
    kubernetes_cluster_ids: uuidSchema.array(),
    ...metadata.shape,
  });
export const legacyExternalDependencySchema = externalDependencySchema.extend({
  cloud_account_id: referenceId.removeDefault(),
});
export const entitySchema = z.union([
  accountSchema,
  teamSchema,
  organizationSchema,
  externalDependencySchema,
  hostSchema,
  repositorySchema,
  kubernetesClusterSchema,
  dataResourceSchema,
]);
export type Team = z.infer<typeof teamSchema>;
export type Host = z.infer<typeof hostSchema>;
export type Entity = z.infer<typeof entitySchema>;
export const createTeamSchema = teamFieldsSchema.extend({
  comment: z.string().trim().max(2000).nullable().optional(),
});
const createOrganizationSchema = organizationFieldsSchema.extend({
  comment: createAccountSchema.shape.comment,
});
export const createHostSchema = hostFieldsSchema.extend({
  comment: z.string().trim().max(2000).nullable().optional(),
});
export const createRepositorySchema = repositoryFieldsSchema.extend({
  comment: createAccountSchema.shape.comment,
});
const createExternalDependencySchema = externalDependencyFieldsSchema.extend({
  comment: createAccountSchema.shape.comment,
});
const createKubernetesClusterSchema = kubernetesClusterFieldsSchema.extend({
  comment: createAccountSchema.shape.comment,
});
const createDataResourceFields = dataResourceFields.extend({
  comment: createAccountSchema.shape.comment,
});
const updateMetadata = {
  external_keys: updateAccountSchema.shape.external_keys,
  expected_revision: revisionSchema,
};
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
export type AuditSnapshot =
  | Entity
  | z.infer<
      typeof legacyDataResourceSchema | typeof legacyExternalDependencySchema
    >;
function objectEvent<T extends ObjectType, S extends z.ZodType<AuditSnapshot>>(
  type: T,
  snapshot: S,
) {
  return eventSchema.extend({
    object_type: z.literal(type),
    before: snapshot.nullable(),
    after: snapshot,
  });
}
export const catalogEventSchema = z.discriminatedUnion('object_type', [
  objectEvent('CloudAccount', accountSchema),
  objectEvent('Team', teamSchema),
  objectEvent('Organization', organizationSchema),
  objectEvent('Host', hostSchema),
  objectEvent('Repository', repositorySchema),
  objectEvent('KubernetesCluster', kubernetesClusterSchema),
  objectEvent(
    'DataResource',
    z.union([dataResourceSchema, legacyDataResourceSchema]),
  ),
  objectEvent(
    'ExternalDependency',
    z.union([externalDependencySchema, legacyExternalDependencySchema]),
  ),
]);
export type CatalogEvent = z.infer<typeof catalogEventSchema>;
const filters = listQuerySchema.extend({
  q: z.string().trim().max(500).optional(),
  archive: z.enum(['all', 'active', 'archived']).default('all'),
});
const organizationFilter = { organization_id: uuidSchema.optional() };
export const teamQuerySchema = filters.extend(organizationFilter);
const infrastructureQuerySchema = filters.extend({
  lifecycle: hostFieldsSchema.shape.lifecycle.removeDefault().optional(),
  criticality: z.enum(criticalities).optional(),
  cloud_account_id: uuidSchema.optional(),
  owner_team_id: uuidSchema.optional(),
});
export const hostQuerySchema = infrastructureQuerySchema.extend({
  kind: z.enum(hostKinds).optional(),
});
export const repositoryQuerySchema = filters.extend({
  kind: z.enum(repositoryKinds).optional(),
});
export const entityQuerySchemas = {
  CloudAccount: listQuerySchema,
  Team: teamQuerySchema,
  Organization: filters,
  Host: hostQuerySchema,
  Repository: repositoryQuerySchema,
  KubernetesCluster: infrastructureQuerySchema.extend({
    management: z.enum(clusterManagementKinds).optional(),
  }),
  DataResource: infrastructureQuerySchema.extend({
    kind: z.enum(dataResourceKinds).optional(),
  }),
  ExternalDependency: infrastructureQuerySchema
    .omit({ cloud_account_id: true })
    .extend(organizationFilter),
};
export const entityFieldsSchemas = {
  CloudAccount: accountFieldsSchema,
  Team: teamFieldsSchema,
  Organization: organizationFieldsSchema,
  Host: hostFieldsSchema,
  Repository: repositoryFieldsSchema,
  KubernetesCluster: kubernetesClusterFieldsSchema,
  DataResource: dataResourceFieldsSchema,
  ExternalDependency: externalDependencyFieldsSchema,
};
export const entitySchemas = {
  CloudAccount: accountSchema,
  Team: teamSchema,
  Organization: organizationSchema,
  Host: hostSchema,
  Repository: repositorySchema,
  KubernetesCluster: kubernetesClusterSchema,
  DataResource: dataResourceSchema,
  ExternalDependency: externalDependencySchema,
};
export const createSchemas = {
  CloudAccount: createAccountSchema,
  Team: createTeamSchema,
  Organization: createOrganizationSchema,
  Host: createHostSchema,
  Repository: createRepositorySchema,
  KubernetesCluster: createKubernetesClusterSchema,
  DataResource: createDataResourceFields.refine(validPlacement, placementIssue),
  ExternalDependency: createExternalDependencySchema,
};
export const updateSchemas = {
  CloudAccount: updateAccountSchema,
  Team: updateTeamSchema,
  Organization: createOrganizationSchema.extend(updateMetadata),
  Host: updateHostSchema,
  Repository: updateRepositorySchema,
  KubernetesCluster: createKubernetesClusterSchema.extend(updateMetadata),
  DataResource: createDataResourceFields
    .extend(updateMetadata)
    .refine(validPlacement, placementIssue),
  ExternalDependency: createExternalDependencySchema.extend(updateMetadata),
};
export const entityPaths = {
  CloudAccount: '/infrastructure',
  Team: '/teams',
  Organization: '/organizations',
  Host: '/hosts',
  Repository: '/repositories',
  KubernetesCluster: '/kubernetes-clusters',
  DataResource: '/data',
  ExternalDependency: '/external-dependencies',
};
export const entityLabels = {
  CloudAccount: 'Облачный аккаунт',
  Team: 'Команда',
  Organization: 'Организация',
  Host: 'Сервер',
  Repository: 'Репозиторий',
  KubernetesCluster: 'Kubernetes-кластер',
  DataResource: 'Ресурс данных',
  ExternalDependency: 'Внешняя зависимость',
};
