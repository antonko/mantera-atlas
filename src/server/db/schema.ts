import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { ObjectType } from '@/server/domain/catalog-schema';
import {
  clusterManagementKinds,
  dataResourceKinds,
  type Entity,
  type Host,
  hostKinds,
  hostRuntimes,
  repositoryKinds,
  serviceKinds,
  serviceRelationFields,
  serviceRelations,
  serviceWebExposures,
} from '../domain/catalog-schema';
import {
  actions,
  criticalities,
  type Hosting,
  hostingKinds,
  lifecycles,
  origins,
} from '../domain/hosting-schema';

const objectColumns = () => ({
  id: uuid().primaryKey().defaultRandom(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  description: text(),
  needs_attention: boolean().notNull().default(false),
  attention_note: text(),
  lifecycle: text({ enum: lifecycles }).notNull().default('active'),
  criticality: text({ enum: criticalities }),
  links: jsonb().$type<Hosting['links']>().notNull().default([]),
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
export const hostings = pgTable(
  'hostings',
  {
    ...objectColumns(),
    ...teamReferences(),
    provider: text().notNull(),
    hosting_kind: text({ enum: hostingKinds }),
    hosting_identifier: text(),
    organization_id: organizationReference(),
  },
  (table) => [
    check(
      'hosting_kind_valid',
      sql`${table.hosting_kind} IN (${sql.raw(hostingKinds.map((kind) => `'${kind}'`).join(', '))})`,
    ),
    index('hostings_organization_idx').on(table.organization_id),
  ],
);
const inet = customType<{ data: string }>({ dataType: () => 'inet' });
const hostingReferences = () => ({
  hosting_id: uuid().references(() => hostings.id, {
    onDelete: 'restrict',
  }),
});
export const hosts = pgTable('hosts', {
  ...objectColumns(),
  ...teamReferences(),
  ...hostingReferences(),
  kind: text({ enum: hostKinds }),
  hostname: text(),
  ip_addresses: inet().array().notNull().default(sql`'{}'::inet[]`),
  stack: jsonb().$type<Host['stack']>().notNull().default([]),
  hosting_scope: text(),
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
  ...hostingReferences(),
  management: text({ enum: clusterManagementKinds }),
  stack: jsonb().$type<Host['stack']>().notNull().default([]),
  hosting_scope: text(),
});
export const dataResources = pgTable(
  'data_resources',
  {
    ...objectColumns(),
    ...teamReferences(),
    ...hostingReferences(),
    host_id: uuid().references(() => hosts.id, { onDelete: 'restrict' }),
    kubernetes_cluster_id: uuid().references(() => kubernetesClusters.id, {
      onDelete: 'restrict',
    }),
    kind: text({ enum: dataResourceKinds }).notNull(),
    stack: jsonb().$type<Host['stack']>().notNull().default([]),
    hosting_scope: text(),
  },
  (table) => [
    check(
      'data_resource_single_placement',
      sql`num_nonnulls(${table.hosting_id}, ${table.host_id}, ${table.kubernetes_cluster_id}) <= 1`,
    ),
    index('data_resources_host_idx').on(table.host_id),
    index('data_resources_cluster_idx').on(table.kubernetes_cluster_id),
  ],
);
export const externalSystems = pgTable(
  'external_systems',
  {
    ...objectColumns(),
    ...teamReferences(),
    organization_id: organizationReference(),
  },
  (table) => [
    index('external_systems_organization_idx').on(table.organization_id),
  ],
);
export const products = pgTable(
  'products',
  {
    ...objectColumns(),
    ...teamReferences(),
    customer_organization_id: organizationReference(),
  },
  (table) => [
    index('products_owner_idx').on(table.owner_team_id),
    index('products_customer_idx').on(table.customer_organization_id),
  ],
);
export const services = pgTable(
  'services',
  {
    ...objectColumns(),
    ...teamReferences(),
    product_id: uuid().references(() => products.id, { onDelete: 'restrict' }),
    kind: text({ enum: serviceKinds }),
  },
  (table) => [
    index('services_product_idx').on(table.product_id),
    index('services_owner_idx').on(table.owner_team_id),
  ],
);
const serviceId = () =>
  uuid()
    .notNull()
    .references(() => services.id, { onDelete: 'restrict' });
export const environments = pgTable('environments', objectColumns());
const environmentCode = () =>
  text()
    .notNull()
    .default('production')
    .references(() => environments.slug);
export const serviceEnvironments = pgTable(
  'service_environments',
  {
    node_id: uuid().notNull().defaultRandom().unique(),
    service_id: serviceId(),
    environment: environmentCode(),
    environment_links: jsonb().$type<Hosting['links']>().notNull().default([]),
    web_exposure: text({ enum: serviceWebExposures }),
    monitoring_url: text(),
    metrics_url: text(),
    logs_url: text(),
    error_tracking_url: text(),
    stack: jsonb().$type<Host['stack']>().notNull().default([]),
  },
  (t) => [
    primaryKey({ columns: [t.service_id, t.environment] }),
    index('service_environments_code_idx').on(t.environment),
  ],
);
const configReference = (t: {
  service_id: AnyPgColumn;
  environment: AnyPgColumn;
}) =>
  foreignKey({
    columns: [t.service_id, t.environment],
    foreignColumns: [
      serviceEnvironments.service_id,
      serviceEnvironments.environment,
    ],
  });
const usage = () => ({ required: boolean(), purpose: text() });
export const serviceRepositories = pgTable(
  'service_repositories',
  {
    service_id: serviceId(),
    repository_id: uuid()
      .notNull()
      .references(() => repositories.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.service_id, table.repository_id] }),
    index('service_repositories_target_idx').on(table.repository_id),
  ],
);
export const serviceHosts = pgTable(
  'service_hosts',
  {
    service_id: serviceId(),
    environment: text().notNull().default('production'),
    host_id: uuid()
      .notNull()
      .references(() => hosts.id, { onDelete: 'restrict' }),
    runtime: text({ enum: hostRuntimes }),
  },
  (table) => [
    configReference(table),
    primaryKey({
      columns: [table.service_id, table.environment, table.host_id],
    }),
    index('service_hosts_target_idx').on(table.host_id),
  ],
);
export const serviceClusters = pgTable(
  'service_clusters',
  {
    service_id: serviceId(),
    environment: text().notNull().default('production'),
    kubernetes_cluster_id: uuid()
      .notNull()
      .references(() => kubernetesClusters.id, { onDelete: 'restrict' }),
  },
  (table) => [
    configReference(table),
    primaryKey({
      columns: [
        table.service_id,
        table.environment,
        table.kubernetes_cluster_id,
      ],
    }),
    index('service_clusters_target_idx').on(table.kubernetes_cluster_id),
  ],
);
export const serviceDataResources = pgTable(
  'service_data_resources',
  {
    service_id: serviceId(),
    environment: text().notNull().default('production'),
    data_resource_id: uuid()
      .notNull()
      .references(() => dataResources.id, { onDelete: 'restrict' }),
    ...usage(),
  },
  (table) => [
    configReference(table),
    primaryKey({
      columns: [table.service_id, table.environment, table.data_resource_id],
    }),
    index('service_data_resources_target_idx').on(table.data_resource_id),
  ],
);
export const serviceIntegrations = pgTable(
  'service_integrations',
  {
    service_id: serviceId(),
    environment: text().notNull().default('production'),
    external_system_id: uuid()
      .notNull()
      .references(() => externalSystems.id, { onDelete: 'restrict' }),
    ...usage(),
    protocol: text(),
  },
  (table) => [
    configReference(table),
    primaryKey({
      columns: [table.service_id, table.environment, table.external_system_id],
    }),
    index('service_integrations_target_idx').on(table.external_system_id),
  ],
);
export const serviceDependencies = pgTable(
  'service_dependencies',
  {
    service_id: serviceId(),
    environment: text().notNull().default('production'),
    depends_on_service_id: serviceId(),
    target_environment: text().notNull().default('production'),
    ...usage(),
    protocol: text(),
  },
  (table) => [
    configReference(table),
    primaryKey({
      columns: [
        table.service_id,
        table.environment,
        table.depends_on_service_id,
      ],
    }),
    foreignKey({
      columns: [table.depends_on_service_id, table.target_environment],
      foreignColumns: [
        serviceEnvironments.service_id,
        serviceEnvironments.environment,
      ],
    }),
    index('service_dependencies_target_idx').on(table.depends_on_service_id),
    check(
      'service_dependency_no_self',
      sql`${table.service_id} <> ${table.depends_on_service_id}`,
    ),
  ],
);
export const externalKeys = pgTable(
  'external_keys',
  {
    key: text().primaryKey(),
    environment: text().references(() => environments.slug),
    object_type: text().notNull(),
    object_id: uuid().notNull(),
    url: text(),
  },
  (table) => [
    index('external_key_owner').on(table.object_type, table.object_id),
  ],
);
export const diagrams = pgTable(
  'diagrams',
  {
    id: uuid().primaryKey().defaultRandom(),
    object_id: uuid(),
    environment: environmentCode(),
    viewport: jsonb().notNull(),
    settings: jsonb().notNull().default({}),
    revision: integer().notNull().default(1),
    created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.object_id, t.environment),
    uniqueIndex('diagrams_architecture_unique')
      .on(t.environment)
      .where(sql`${t.object_id} IS NULL`),
  ],
);
export const diagramNodes = pgTable(
  'diagram_nodes',
  {
    diagram_id: uuid()
      .notNull()
      .references(() => diagrams.id),
    node_key: text().notNull(),
    object_id: uuid().notNull(),
    x: doublePrecision().notNull(),
    y: doublePrecision().notNull(),
  },
  (table) => [primaryKey({ columns: [table.diagram_id, table.node_key] })],
);

export const atlasUsers = pgTable(
  'atlas_users',
  {
    id: uuid().primaryKey().defaultRandom(),
    issuer: text().notNull(),
    subject: text().notNull(),
    display_name: text().notNull(),
  },
  (t) => [unique().on(t.issuer, t.subject)],
);

export const atlasMcpKeys = pgTable('atlas_mcp_keys', {
  user_id: uuid()
    .primaryKey()
    .references(() => atlasUsers.id, { onDelete: 'cascade' }),
  id: uuid().notNull().defaultRandom().unique(),
  token_hash: text().notNull().unique(),
  created_at: timestamp({ withTimezone: true })
    .notNull()
    .default(sql`clock_timestamp()`),
});

export const atlasMcpGrants = pgTable(
  'atlas_mcp_grants',
  {
    user_id: uuid()
      .primaryKey()
      .references(() => atlasUsers.id, { onDelete: 'cascade' }),
    refresh_token_encrypted: text(),
    access_level: text().$type<'reader' | 'editor'>(),
    rights_valid_until: timestamp({ withTimezone: true }).notNull(),
    decision_seq: bigint({ mode: 'bigint' }).notNull(),
  },
  (t) => [
    check(
      'mcp_grant_access_level',
      sql`${t.access_level} IN ('reader','editor')`,
    ),
  ],
);

export const atlasSessions = pgTable(
  'atlas_sessions',
  {
    token_hash: text().primaryKey(),
    user_id: uuid()
      .notNull()
      .references(() => atlasUsers.id),
    access_level: text().$type<'reader' | 'editor'>().notNull(),
    rights_valid_until: timestamp({ withTimezone: true }).notNull(),
    expires_at: timestamp({ withTimezone: true }).notNull(),
    decision_seq: bigint({ mode: 'bigint' }).notNull().default(sql`0`),
  },
  (t) => [
    check(
      'session_access_level',
      sql`${t.access_level} IN ('reader','editor')`,
    ),
  ],
);

type ReceiptObject = { type: ObjectType; id: string };

export const chatReceipts = pgTable(
  'chat_receipts',
  {
    session_hash: text()
      .notNull()
      .references(() => atlasSessions.token_hash, { onDelete: 'cascade' }),
    request_id: uuid().notNull(),
    fingerprint: text().notNull(),
    state: text()
      .$type<'pending' | 'saved' | 'cancelled' | 'conflict'>()
      .notNull(),
    code: text().$type<'REVISION_CONFLICT'>(),
    transaction_id: uuid(),
    objects: jsonb().$type<(ReceiptObject & { revision: number })[]>(),
    conflicts: jsonb().$type<ReceiptObject[]>(),
  },
  (t) => [unique('chat_receipt_once').on(t.session_hash, t.request_id)],
);

export const oidcAttempts = pgTable('oidc_attempts', {
  state: text().primaryKey(),
  seq: bigint({ mode: 'bigint' }).generatedAlwaysAsIdentity().notNull(),
  browser_hash: text().notNull(),
  nonce: text().notNull(),
  verifier: text().notNull(),
  return_path: text().notNull(),
  started_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  session_hash: text().references(() => atlasSessions.token_hash, {
    onDelete: 'cascade',
  }),
});

export const auditEvents = pgTable(
  'audit_events',
  {
    environment: text(),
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
    actor_user_id: uuid().references(() => atlasUsers.id),
    comment: text(),
    revision: integer().notNull(),
    reverted_to_revision: integer(),
    changed_fields: text().array().notNull(),
    before: jsonb().$type<Entity>(),
    after: jsonb().$type<Entity>().notNull(),
  },
  (table) => [
    check(
      'audit_target',
      sql`(${table.object_type} IS NOT NULL AND ${table.object_id} IS NOT NULL AND ${table.diagram_id} IS NULL) OR (${table.object_type} IS NULL AND ${table.object_id} IS NULL AND ${table.diagram_id} IS NOT NULL)`,
    ),
    check(
      'audit_author',
      sql`(${table.origin} = 'import' AND ${table.actor_kind} = 'system' AND ${table.actor_user_id} IS NULL)
        OR (${table.origin} IN ('web', 'mcp', 'chat') AND ${table.actor_kind} = 'user' AND ${table.actor_user_id} IS NOT NULL)`,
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
    `(SELECT string_agg(concat_ws(' ',l->>'title',l->>'url'),' ') FROM jsonb_array_elements(c.links) l)`,
    `(SELECT string_agg(concat_ws(' ',b.key,b.url),' ') FROM external_keys b WHERE b.object_type='${type}' AND b.object_id=c.id)`,
  ];
  return `SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, '${type}'::text AS object_type, concat_ws(' ',${search.join(',')}) AS search_text, c.needs_attention FROM ${table} c`;
}

const organizationSearch =
  '(SELECT name FROM organizations WHERE id=c.organization_id)';
const catalogViewSql = [
  catalogRows('Hosting', 'hostings', [
    'c.provider',
    'c.hosting_identifier',
    organizationSearch,
  ]),
  catalogRows('Team', 'teams', ['c.contact', organizationSearch]),
  catalogRows('Environment', 'environments'),
  catalogRows('Organization', 'organizations'),
  catalogRows('Product', 'products', [
    '(SELECT name FROM organizations WHERE id=c.customer_organization_id)',
  ]),
  catalogRows('Service', 'services', [
    'c.kind',
    `(SELECT string_agg(concat_ws(' ',e->>'name',e->>'version'),' ') FROM service_environments se CROSS JOIN LATERAL jsonb_array_elements(se.stack) e WHERE se.service_id=c.id)`,
    '(SELECT name FROM products WHERE id=c.product_id)',
  ]),
  catalogRows('Host', 'hosts', [
    'c.hostname',
    "array_to_string(c.ip_addresses,' ')",
    stackSearch,
    'c.hosting_scope',
  ]),
  catalogRows('Repository', 'repositories', ['c.url']),
  catalogRows('KubernetesCluster', 'kubernetes_clusters', [
    stackSearch,
    'c.hosting_scope',
  ]),
  catalogRows('DataResource', 'data_resources', [
    'c.kind',
    stackSearch,
    'c.hosting_scope',
  ]),
  catalogRows('ExternalSystem', 'external_systems', [organizationSearch]),
].join(' UNION ALL ');

function edgeRows(
  relation: string,
  source: string,
  target: string,
  table: string,
  sourceId: string,
  targetId: string,
  attributes: Partial<
    Record<'required' | 'purpose' | 'protocol' | 'runtime', string>
  > = {},
) {
  const scoped =
    source === 'Service' &&
    ['uses', 'runs_on', 'depends_on', 'integrates_with'].includes(relation);
  return `SELECT '${relation}'::text AS relation_type,'${source}'::text AS source_type,${sourceId} AS source_id,'${target}'::text AS target_type,${targetId} AS target_id,${attributes.required ?? 'NULL::boolean'} AS required,${attributes.purpose ?? 'NULL::text'} AS purpose,${attributes.protocol ?? 'NULL::text'} AS protocol,${attributes.runtime ?? 'NULL::text'} AS runtime,${scoped ? 'environment' : 'NULL::text'} AS environment,${relation === 'depends_on' ? 'target_environment' : 'NULL::text'} AS target_environment FROM ${table} WHERE ${targetId} IS NOT NULL`;
}

const placedObjects = [
  ['Host', 'hosts'],
  ['KubernetesCluster', 'kubernetes_clusters'],
  ['DataResource', 'data_resources'],
] as const;
const graphViewSql = [
  edgeRows('owned_by', 'Product', 'Team', 'products', 'id', 'owner_team_id'),
  edgeRows(
    'commissioned_by',
    'Product',
    'Organization',
    'products',
    'id',
    'customer_organization_id',
  ),
  edgeRows('owned_by', 'Service', 'Team', 'services', 'id', 'owner_team_id'),
  edgeRows('part_of', 'Service', 'Product', 'services', 'id', 'product_id'),
  ...serviceRelationFields.map((field) => {
    const { role, target, key, attributes } = serviceRelations[field];
    return edgeRows(
      role,
      'Service',
      target,
      `service_${field}`,
      'service_id',
      key,
      field === 'clusters'
        ? { runtime: "'kubernetes'::text" }
        : Object.fromEntries(
            attributes.map((attribute) => [attribute, attribute]),
          ),
    );
  }),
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
    'Hosting',
    'Organization',
    'hostings',
    'id',
    'organization_id',
  ),
  edgeRows(
    'legally_owned_by',
    'ExternalSystem',
    'Organization',
    'external_systems',
    'id',
    'organization_id',
  ),
  edgeRows('owned_by', 'Hosting', 'Team', 'hostings', 'id', 'owner_team_id'),
  ...placedObjects.flatMap(([type, table]) => [
    edgeRows('owned_by', type, 'Team', table, 'id', 'owner_team_id'),
    edgeRows('hosted_in', type, 'Hosting', table, 'id', 'hosting_id'),
  ]),
  edgeRows(
    'owned_by',
    'ExternalSystem',
    'Team',
    'external_systems',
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
  needs_attention: boolean(),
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
  environment: text(),
  target_environment: text(),
}).as(sql.raw(graphViewSql));
