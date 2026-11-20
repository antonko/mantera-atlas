import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  pgView,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  type AuditSnapshot,
  clusterManagementKinds,
  dataResourceKinds,
  type Host,
  hostKinds,
  repositoryKinds,
} from '../domain/catalog-schema';
import {
  actions,
  type CloudAccount,
  criticalities,
  lifecycles,
  origins,
} from '../domain/cloud-account-schema';

const objectColumns = () => ({
  id: uuid().primaryKey().defaultRandom(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  description: text(),
  lifecycle: text({ enum: lifecycles }).notNull().default('active'),
  criticality: text({ enum: criticalities }),
  links: jsonb().$type<CloudAccount['links']>().notNull().default([]),
  revision: integer().notNull().default(1),
  created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updated_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  archived_at: timestamp({ withTimezone: true }),
});
export const organizations = pgTable('organizations', objectColumns());
const organizationReference = () =>
  uuid().references(() => organizations.id, {
    onDelete: 'restrict',
  });
export const teams = pgTable(
  'teams',
  {
    ...objectColumns(),
    contact: text(),
    organization_id: organizationReference(),
  },
  (table) => [index('teams_organization_idx').on(table.organization_id)],
);
const teamReferences = () => ({
  owner_team_id: uuid().references(() => teams.id, { onDelete: 'restrict' }),
});
export const cloudAccounts = pgTable(
  'cloud_accounts',
  {
    ...objectColumns(),
    ...teamReferences(),
    provider: text().notNull(),
    account_identifier: text(),
    organization_id: organizationReference(),
  },
  (table) => [
    index('cloud_accounts_organization_idx').on(table.organization_id),
  ],
);
const inet = customType<{ data: string }>({ dataType: () => 'inet' });
const accountReferences = () => ({
  cloud_account_id: uuid().references(() => cloudAccounts.id, {
    onDelete: 'restrict',
  }),
});
export const hosts = pgTable('hosts', {
  ...objectColumns(),
  ...teamReferences(),
  ...accountReferences(),
  kind: text({ enum: hostKinds }),
  hostname: text(),
  ip_addresses: inet().array().notNull().default(sql`'{}'::inet[]`),
  stack: jsonb().$type<Host['stack']>().notNull().default([]),
  cloud_scope: text(),
});
export const repositories = pgTable('repositories', {
  ...objectColumns(),
  url: text().notNull().unique(),
  kind: text({ enum: repositoryKinds }),
  default_branch: text(),
});
export const kubernetesClusters = pgTable('kubernetes_clusters', {
  ...objectColumns(),
  ...teamReferences(),
  ...accountReferences(),
  management: text({ enum: clusterManagementKinds }),
  stack: jsonb().$type<Host['stack']>().notNull().default([]),
  cloud_scope: text(),
});
export const dataResources = pgTable(
  'data_resources',
  {
    ...objectColumns(),
    ...teamReferences(),
    ...accountReferences(),
    host_id: uuid().references(() => hosts.id, { onDelete: 'restrict' }),
    kubernetes_cluster_id: uuid().references(() => kubernetesClusters.id, {
      onDelete: 'restrict',
    }),
    kind: text({ enum: dataResourceKinds }).notNull(),
    stack: jsonb().$type<Host['stack']>().notNull().default([]),
    cloud_scope: text(),
  },
  (table) => [
    check(
      'data_resource_single_placement',
      sql`num_nonnulls(${table.cloud_account_id}, ${table.host_id}, ${table.kubernetes_cluster_id}) <= 1`,
    ),
    index('data_resources_host_idx').on(table.host_id),
    index('data_resources_cluster_idx').on(table.kubernetes_cluster_id),
  ],
);
export const externalDependencies = pgTable(
  'external_dependencies',
  {
    ...objectColumns(),
    ...teamReferences(),
    organization_id: organizationReference(),
  },
  (table) => [
    index('external_dependencies_organization_idx').on(table.organization_id),
  ],
);
export const externalKeys = pgTable(
  'external_keys',
  {
    key: text().primaryKey(),
    object_type: text().notNull(),
    object_id: uuid().notNull(),
    url: text(),
  },
  (table) => [
    index('external_key_owner').on(table.object_type, table.object_id),
  ],
);
export const auditEvents = pgTable(
  'audit_events',
  {
    event_id: uuid().primaryKey().defaultRandom(),
    seq: bigint({ mode: 'bigint' }).generatedAlwaysAsIdentity().notNull(),
    occurred_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    transaction_id: uuid().notNull(),
    object_type: text(),
    object_id: uuid(),
    diagram_id: uuid(),
    related_object_ids: uuid().array().notNull().default(sql`'{}'::uuid[]`),
    action: text({ enum: actions }).notNull(),
    origin: text({ enum: origins }).notNull(),
    actor_kind: text().notNull(),
    actor_label: text(),
    comment: text(),
    revision: integer().notNull(),
    reverted_to_revision: integer(),
    changed_fields: text().array().notNull(),
    before: jsonb().$type<AuditSnapshot>(),
    after: jsonb().$type<AuditSnapshot>().notNull(),
  },
  (table) => [
    check(
      'audit_target',
      sql`(${table.object_type} IS NOT NULL AND ${table.object_id} IS NOT NULL AND ${table.diagram_id} IS NULL) OR (${table.object_type} IS NULL AND ${table.object_id} IS NULL AND ${table.diagram_id} IS NOT NULL)`,
    ),
    unique('audit_seq').on(table.seq),
    index('audit_object').on(table.object_type, table.object_id),
    index('audit_diagram').on(table.diagram_id),
    index('audit_transaction').on(table.transaction_id),
    index('audit_related').using('gin', table.related_object_ids),
  ],
);

const stackSearch = `(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e)`;

function catalogRows(type: string, table: string, fields: string[] = []) {
  const search = [
    'c.name',
    'c.slug',
    'c.description',
    ...fields,
    `(SELECT string_agg(b.key,' ') FROM external_keys b WHERE b.object_type='${type}' AND b.object_id=c.id)`,
  ];
  return `SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, '${type}'::text AS object_type, concat_ws(' ',${search.join(',')}) AS search_text FROM ${table} c`;
}

const organizationSearch =
  '(SELECT name FROM organizations WHERE id=c.organization_id)';
const catalogViewSql = [
  catalogRows('CloudAccount', 'cloud_accounts', [
    'c.provider',
    'c.account_identifier',
    organizationSearch,
  ]),
  catalogRows('Team', 'teams', ['c.contact', organizationSearch]),
  catalogRows('Organization', 'organizations'),
  catalogRows('Host', 'hosts', [
    'c.hostname',
    "array_to_string(c.ip_addresses,' ')",
    stackSearch,
    'c.cloud_scope',
  ]),
  catalogRows('Repository', 'repositories', ['c.url']),
  catalogRows('KubernetesCluster', 'kubernetes_clusters', [
    stackSearch,
    'c.cloud_scope',
  ]),
  catalogRows('DataResource', 'data_resources', [
    'c.kind',
    stackSearch,
    'c.cloud_scope',
  ]),
  catalogRows('ExternalDependency', 'external_dependencies', [
    organizationSearch,
  ]),
].join(' UNION ALL ');

function edgeRows(
  relation: string,
  source: string,
  target: string,
  table: string,
  sourceId: string,
  targetId: string,
) {
  return `SELECT '${relation}'::text AS relation_type,'${source}'::text AS source_type,${sourceId} AS source_id,'${target}'::text AS target_type,${targetId} AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM ${table} WHERE ${targetId} IS NOT NULL`;
}

const placedObjects = [
  ['Host', 'hosts'],
  ['KubernetesCluster', 'kubernetes_clusters'],
  ['DataResource', 'data_resources'],
] as const;
const graphViewSql = [
  edgeRows(
    'belongs_to_organization',
    'Team',
    'Organization',
    'teams',
    'id',
    'organization_id',
  ),
  edgeRows(
    'legally_owned_by',
    'CloudAccount',
    'Organization',
    'cloud_accounts',
    'id',
    'organization_id',
  ),
  edgeRows(
    'legally_owned_by',
    'ExternalDependency',
    'Organization',
    'external_dependencies',
    'id',
    'organization_id',
  ),
  edgeRows(
    'owned_by',
    'CloudAccount',
    'Team',
    'cloud_accounts',
    'id',
    'owner_team_id',
  ),
  ...placedObjects.flatMap(([type, table]) => [
    edgeRows('owned_by', type, 'Team', table, 'id', 'owner_team_id'),
    edgeRows(
      'hosted_in',
      type,
      'CloudAccount',
      table,
      'id',
      'cloud_account_id',
    ),
  ]),
  edgeRows(
    'owned_by',
    'ExternalDependency',
    'Team',
    'external_dependencies',
    'id',
    'owner_team_id',
  ),
  edgeRows(
    'runs_on',
    'DataResource',
    'Host',
    'data_resources',
    'id',
    'host_id',
  ),
  edgeRows(
    'runs_on',
    'DataResource',
    'KubernetesCluster',
    'data_resources',
    'id',
    'kubernetes_cluster_id',
  ),
].join(' UNION ALL ');
export const catalogObjects = pgView('catalog_objects', {
  id: uuid(),
  slug: text(),
  name: text(),
  description: text(),
  lifecycle: text(),
  criticality: text(),
  links: jsonb(),
  revision: integer(),
  created_at: timestamp({ withTimezone: true }),
  updated_at: timestamp({ withTimezone: true }),
  archived_at: timestamp({ withTimezone: true }),
  object_type: text(),
  search_text: text(),
}).as(sql.raw(catalogViewSql));
export const graphEdges = pgView('graph_edges', {
  relation_type: text(),
  source_type: text(),
  source_id: uuid(),
  target_type: text(),
  target_id: uuid(),
  required: boolean(),
  purpose: text(),
  protocol: text(),
  runtime: text(),
}).as(sql.raw(graphViewSql));
