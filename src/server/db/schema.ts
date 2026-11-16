import { getTableColumns, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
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
  actions,
  bindingKinds,
  type CloudAccount,
  criticalities,
  lifecycles,
  origins,
  providers,
  systems,
} from '../domain/cloud-account-schema';

const objectColumns = {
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
};
// shortcut: ссылки на Team отложены пользователем, добавить внешние ключи вместе со срезом Team
export const cloudAccounts = pgTable('cloud_accounts', {
  ...objectColumns,
  provider: text({ enum: providers }).notNull(),
  account_identifier: text(),
  billing_entity: text(),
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
    before: jsonb().$type<CloudAccount>(),
    after: jsonb().$type<CloudAccount>().notNull(),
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

const {
  provider: _provider,
  account_identifier: _accountIdentifier,
  billing_entity: _billingEntity,
  ...catalogColumns
} = getTableColumns(cloudAccounts);
export const catalogObjects = pgView('catalog_objects').as((qb) =>
  qb
    .select({
      ...catalogColumns,
      object_type: sql<string>`'CloudAccount'`.as('object_type'),
      search_text:
        sql<string>`concat_ws(' ', ${cloudAccounts.name}, ${cloudAccounts.slug}, ${cloudAccounts.description}, array_to_string(${cloudAccounts.tags}, ' '), (SELECT string_agg(external_id, ' ') FROM external_bindings WHERE object_type = 'CloudAccount' AND object_id = "cloud_accounts"."id"))`.as(
          'search_text',
        ),
    })
    .from(cloudAccounts),
);
// shortcut: исходящих связей в срезе CloudAccount нет, расширить UNION ALL при реализации Team и hosted_in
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
}).as(sql`SELECT NULL::text AS relation_type, NULL::text AS source_type, NULL::uuid AS source_id,
  NULL::text AS target_type, NULL::uuid AS target_id, NULL::boolean AS required,
  NULL::text AS purpose, NULL::text AS protocol, NULL::text AS runtime WHERE false`);
