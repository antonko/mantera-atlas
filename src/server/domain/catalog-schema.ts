import { z } from 'zod';
import {
  accountFieldsSchema,
  accountSchema,
  attentionUpdateFields,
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
export const serviceKinds = [
  'api',
  'frontend',
  'worker',
  'job',
  'other',
] as const;
export const serviceWebExposures = ['public', 'internal', 'no_http'] as const;
export const hostRuntimes = ['docker', 'swarm', 'vm-native', 'other'] as const;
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
  Product: 'Организация-заказчик',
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
export const productFieldsSchema = ownedFields.extend({
  customer_organization_id: referenceId,
});

export const serviceRelations = {
  repositories: {
    target: 'Repository',
    key: 'repository_id',
    role: 'source_in',
    attributes: [],
  },
  hosts: {
    target: 'Host',
    key: 'host_id',
    role: 'runs_on',
    attributes: ['runtime'],
  },
  clusters: {
    target: 'KubernetesCluster',
    key: 'kubernetes_cluster_id',
    role: 'runs_on',
    attributes: [],
  },
  data_resources: {
    target: 'DataResource',
    key: 'data_resource_id',
    role: 'uses',
    attributes: ['required', 'purpose'],
  },
  integrations: {
    target: 'ExternalDependency',
    key: 'external_dependency_id',
    role: 'integrates_with',
    attributes: ['required', 'purpose', 'protocol'],
  },
  dependencies: {
    target: 'Service',
    key: 'depends_on_service_id',
    role: 'depends_on',
    attributes: ['required', 'purpose', 'protocol'],
  },
} as const;
export type ServiceRelationField = keyof typeof serviceRelations;
export const serviceRelationFields = Object.keys(
  serviceRelations,
) as ServiceRelationField[];

const targetId = uuidSchema.toLowerCase();
const usageFields = {
  required: z.boolean().nullable().default(null),
  purpose: z.string().trim().max(2000).nullable().default(null),
};
const dependencyFields = {
  ...usageFields,
  protocol: z.string().trim().max(200).nullable().default(null),
};
export const serviceFieldsSchema = ownedFields.extend({
  product_id: referenceId,
  kind: z.enum(serviceKinds).nullable().default(null),
  web_exposure: z.enum(serviceWebExposures).nullable().default(null),
  monitoring_url: safeUrlSchema.nullable().default(null),
  metrics_url: safeUrlSchema.nullable().default(null),
  logs_url: safeUrlSchema.nullable().default(null),
  error_tracking_url: safeUrlSchema.nullable().default(null),
  stack: stackSchema.default([]),
  repositories: z.strictObject({ repository_id: targetId }).array().default([]),
  hosts: z
    .strictObject({
      host_id: targetId,
      runtime: z.enum(hostRuntimes).nullable().default(null),
    })
    .array()
    .default([]),
  clusters: z
    .strictObject({ kubernetes_cluster_id: targetId })
    .array()
    .default([]),
  data_resources: z
    .strictObject({ data_resource_id: targetId, ...usageFields })
    .array()
    .default([]),
  integrations: z
    .strictObject({ external_dependency_id: targetId, ...dependencyFields })
    .array()
    .default([]),
  dependencies: z
    .strictObject({ depends_on_service_id: targetId, ...dependencyFields })
    .array()
    .default([]),
});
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
export const productSchema = productFieldsSchema.extend(metadata.shape);
export const serviceSchema = serviceFieldsSchema.extend(metadata.shape);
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
export const entitySchema = z.union([
  accountSchema,
  teamSchema,
  organizationSchema,
  productSchema,
  serviceSchema,
  externalDependencySchema,
  hostSchema,
  repositorySchema,
  kubernetesClusterSchema,
  dataResourceSchema,
]);
export type Team = z.infer<typeof teamSchema>;
export type Host = z.infer<typeof hostSchema>;
export type Service = z.infer<typeof serviceSchema>;
export type Entity = z.infer<typeof entitySchema>;
export const createTeamSchema = teamFieldsSchema.extend({
  comment: z.string().trim().max(2000).nullable().optional(),
});
const createOrganizationSchema = organizationFieldsSchema.extend({
  comment: createAccountSchema.shape.comment,
});
const createProductSchema = productFieldsSchema.extend({
  comment: createAccountSchema.shape.comment,
});
const createServiceSchema = serviceFieldsSchema.extend({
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
  ...attentionUpdateFields,
  external_keys: updateAccountSchema.shape.external_keys,
  expected_revision: revisionSchema,
};
export const updateRepositorySchema =
  createRepositorySchema.extend(updateMetadata);
export const updateTeamSchema = createTeamSchema.extend(updateMetadata);
export const updateHostSchema = createHostSchema.extend(updateMetadata);
function objectEvent<T extends ObjectType, S extends z.ZodType<Entity>>(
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
  objectEvent('Product', productSchema),
  objectEvent('Service', serviceSchema),
  objectEvent('Host', hostSchema),
  objectEvent('Repository', repositorySchema),
  objectEvent('KubernetesCluster', kubernetesClusterSchema),
  objectEvent('DataResource', dataResourceSchema),
  objectEvent('ExternalDependency', externalDependencySchema),
]);
export type CatalogEvent = z.infer<typeof catalogEventSchema>;
export const attentionFilterSchema = z.enum(['required', 'clear']).optional();
const filters = listQuerySchema.extend({
  attention: attentionFilterSchema.describe(
    'required — требует внимания, clear — без отметки',
  ),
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
export const catalogSearchMaxLength = 2400;
export const catalogSearchSchema = filters.extend({
  q: z.string().trim().min(1).max(catalogSearchMaxLength),
  object_type: objectTypeSchema.optional(),
});
export const entityQuerySchemas = {
  CloudAccount: filters,
  Team: teamQuerySchema,
  Organization: filters,
  Product: infrastructureQuerySchema.omit({ cloud_account_id: true }).extend({
    customer_organization_id: uuidSchema.optional(),
  }),
  Service: infrastructureQuerySchema.omit({ cloud_account_id: true }).extend({
    product_id: uuidSchema.optional(),
    kind: z.enum(serviceKinds).optional(),
  }),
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
  Product: productFieldsSchema,
  Service: serviceFieldsSchema,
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
  Product: productSchema,
  Service: serviceSchema,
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
  Product: createProductSchema,
  Service: createServiceSchema,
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
  Product: createProductSchema.extend(updateMetadata),
  Service: createServiceSchema.extend({
    ...updateMetadata,
    web_exposure: serviceFieldsSchema.shape.web_exposure
      .removeDefault()
      .optional(),
    monitoring_url: serviceFieldsSchema.shape.monitoring_url
      .removeDefault()
      .optional(),
    metrics_url: serviceFieldsSchema.shape.metrics_url
      .removeDefault()
      .optional(),
    logs_url: serviceFieldsSchema.shape.logs_url.removeDefault().optional(),
    error_tracking_url: serviceFieldsSchema.shape.error_tracking_url
      .removeDefault()
      .optional(),
    repositories: serviceFieldsSchema.shape.repositories
      .removeDefault()
      .optional(),
    hosts: serviceFieldsSchema.shape.hosts.removeDefault().optional(),
    clusters: serviceFieldsSchema.shape.clusters.removeDefault().optional(),
    data_resources: serviceFieldsSchema.shape.data_resources
      .removeDefault()
      .optional(),
    integrations: serviceFieldsSchema.shape.integrations
      .removeDefault()
      .optional(),
    dependencies: serviceFieldsSchema.shape.dependencies
      .removeDefault()
      .optional(),
  }),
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
  Product: '/products',
  Service: '/services',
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
  Product: 'Продукт',
  Service: 'Сервис',
  Host: 'Сервер',
  Repository: 'Репозиторий',
  KubernetesCluster: 'Kubernetes-кластер',
  DataResource: 'Ресурс данных',
  ExternalDependency: 'Внешняя зависимость',
};
