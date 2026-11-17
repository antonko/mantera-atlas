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
import { type Entity, type Host, hostKinds } from '../domain/catalog-schema';
import {
  actions,
  bindingKinds,
  type CloudAccount,
  criticalities,
  lifecycles,
  origins,
  providers,
  systems,
} from '../domain/cloud-account-schema';

const objectColumns = () => ({
  id: uuid().primaryKey().defaultRandom(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  description: text(),
  lifecycle: text({ enum: lifecycles }).notNull().default('active'),
  criticality: text({ enum: criticalities }),
  tags: text().array().notNull().default(sql`'{}'::text[]`),
  links: jsonb().$type<CloudAccount['links']>().notNull().default([]),
  revision: integer().notNull().default(1),
  created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updated_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  archived_at: timestamp({ withTimezone: true }),
});
export const teams = pgTable('teams', {
  ...objectColumns(),
  contact: text(),
});
const teamReferences = () => ({
  owner_team_id: uuid().references(() => teams.id, { onDelete: 'restrict' }),
  operator_team_id: uuid().references(() => teams.id, { onDelete: 'restrict' }),
});
export const cloudAccounts = pgTable('cloud_accounts', {
  ...objectColumns(),
  ...teamReferences(),
  provider: text({ enum: providers }).notNull(),
  account_identifier: text(),
  billing_entity: text(),
});
const inet = customType<{ data: string }>({ dataType: () => 'inet' });
export const hosts = pgTable('hosts', {
  ...objectColumns(),
  ...teamReferences(),
  cloud_account_id: uuid().references(() => cloudAccounts.id, {
    onDelete: 'restrict',
  }),
  kind: text({ enum: hostKinds }),
  hostname: text(),
  ip_addresses: inet().array().notNull().default(sql`'{}'::inet[]`),
  stack: jsonb().$type<Host['stack']>().notNull().default([]),
  cloud_scope: text(),
});
export const externalBindings = pgTable(
  'external_bindings',
  {
    id: uuid().primaryKey().defaultRandom(),
    object_type: text().notNull(),
    object_id: uuid().notNull(),
    system: text({ enum: systems }).notNull(),
    kind: text({ enum: bindingKinds }),
    scope: text(),
    external_id: text().notNull(),
    url: text(),
  },
  (table) => [
    unique('external_binding_identity')
      .on(table.system, table.kind, table.scope, table.external_id)
      .nullsNotDistinct(),
    index('binding_owner').on(table.object_type, table.object_id),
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
    before: jsonb().$type<Entity>(),
    after: jsonb().$type<Entity>().notNull(),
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

const catalogViewSql = `SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.tags,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'CloudAccount'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,array_to_string(c.tags,' '),c.provider,c.account_identifier,c.billing_entity,(SELECT string_agg(b.external_id,' ') FROM external_bindings b WHERE b.object_type='CloudAccount' AND b.object_id=c.id)) AS search_text FROM cloud_accounts c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.tags,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Team'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,array_to_string(c.tags,' '),c.contact,(SELECT string_agg(b.external_id,' ') FROM external_bindings b WHERE b.object_type='Team' AND b.object_id=c.id)) AS search_text FROM teams c UNION ALL SELECT c.id,c.slug,c.name,c.description,c.lifecycle,c.criticality,c.tags,c.links,c.revision,c.created_at,c.updated_at,c.archived_at, 'Host'::text AS object_type, concat_ws(' ',c.name,c.slug,c.description,array_to_string(c.tags,' '),c.hostname,array_to_string(c.ip_addresses,' '),(SELECT string_agg((e->>'name') || ' ' || (e->>'version'), ' ') FROM jsonb_array_elements(c.stack) e),c.cloud_scope,(SELECT string_agg(b.external_id,' ') FROM external_bindings b WHERE b.object_type='Host' AND b.object_id=c.id)) AS search_text FROM hosts c`;
const graphViewSql = `SELECT 'owned_by'::text AS relation_type,'CloudAccount'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM cloud_accounts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'operated_by'::text AS relation_type,'CloudAccount'::text AS source_type,id AS source_id,'Team'::text AS target_type,operator_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM cloud_accounts WHERE operator_team_id IS NOT NULL UNION ALL SELECT 'owned_by'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'Team'::text AS target_type,owner_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE owner_team_id IS NOT NULL UNION ALL SELECT 'operated_by'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'Team'::text AS target_type,operator_team_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE operator_team_id IS NOT NULL UNION ALL SELECT 'hosted_in'::text AS relation_type,'Host'::text AS source_type,id AS source_id,'CloudAccount'::text AS target_type,cloud_account_id AS target_id,NULL::boolean AS required,NULL::text AS purpose,NULL::text AS protocol,NULL::text AS runtime FROM hosts WHERE cloud_account_id IS NOT NULL`;
export const catalogObjects = pgView('catalog_objects', {
  id: uuid(),
  slug: text(),
  name: text(),
  description: text(),
  lifecycle: text(),
  criticality: text(),
  tags: text().array(),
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
