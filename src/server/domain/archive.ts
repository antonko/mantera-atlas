import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Relations } from './catalog';
import {
  entityLabels,
  type ObjectType,
  placementFields,
  serviceRelationFields,
  serviceRelations,
} from './catalog-schema';

export const cleanupActor = 'Atlas: очистка связей архива';

export function archivePlan(
  type: ObjectType,
  id: string,
  revision: number,
  name: string,
  relations: Relations,
) {
  const { incoming, outgoing } = relations;
  const counts: Record<string, number> = {};
  const affected = [
    ...incoming.map((edge) => edge.source_type),
    ...outgoing.map((edge) => edge.target_type),
  ];
  for (const key of affected) counts[key] = (counts[key] ?? 0) + 1;
  const summary = Object.entries(counts)
    .map(([key, count]) => entityLabels[key as ObjectType] + ' — ' + count)
    .join(', ');
  return {
    confirmation_required: true,
    id,
    name,
    plan_id: createHash('sha256')
      .update(JSON.stringify([type, id, revision, incoming, outgoing]))
      .digest('hex'),
    expected_revision: revision,
    message: `Архивировать «${name}». Будет удалено связей: ${affected.length}.${summary ? ' ' + summary + '.' : ''} Связанные объекты останутся в каталоге. Восстановление не вернёт связи.`,
    relations,
  };
}

type Fields = Record<string, unknown>;
type Links = Record<string, unknown>[];
export function detach(
  fields: Fields,
  columns: string[],
  targets?: Set<string>,
) {
  for (const column of columns)
    if (column in fields && (!targets || targets.has(String(fields[column]))))
      fields[column] = null;
  for (const field of serviceRelationFields)
    if (field in fields) {
      const { key } = serviceRelations[field];
      fields[field] = (fields[field] as Links).filter(
        (link) => targets?.has(String(link[key])) === false,
      );
    }
}

// История фиксирует удаление на стороне источника, в том числе при очистке старого архива.
export async function protectArchiveChanges(
  client: PoolClient,
  type: ObjectType,
  id: string,
  revision: number,
  fields: Fields,
  current: Fields,
  columns: string[],
) {
  const events = await client.query<{ before: Fields; after: Fields }>(
    `
 SELECT e.before,e.after FROM audit_events e
 WHERE e.object_type=$1 AND e.object_id=$2 AND e.revision>$3 AND e.before IS NOT NULL
 AND ((e.origin='import' AND e.actor_label=$4) OR EXISTS
 (SELECT 1 FROM audit_events a WHERE a.transaction_id=e.transaction_id AND a.action='archive'))`,
    [type, id, revision, cleanupActor],
  );
  for (const { before, after } of events.rows) {
    for (const column of columns) {
      if (!before[column] || after[column] || fields[column] !== before[column])
        continue;
      if (
        type === 'DataResource' &&
        placementFields.some((key) => key === column)
      ) {
        for (const key of placementFields) fields[key] = current[key];
      } else fields[column] = current[column];
    }
    if (type !== 'Service') continue;
    // Репозитории принадлежат сервису независимо от состава его окружений.
    protectLinks('repositories', fields, before, after, current);
    const configs = (row: Fields) => [
      row,
      ...((row.other_environments ?? []) as Fields[]),
    ];
    for (const config of configs(fields)) {
      const same = (row: Fields) =>
        (row.environment ?? 'production') ===
        (config.environment ?? 'production');
      const old = configs(before).find(same);
      const next = configs(after).find(same);
      const now = configs(current).find(same);
      if (!old || !next) continue;
      for (const field of serviceRelationFields)
        if (field !== 'repositories')
          protectLinks(field, config, old, next, now);
    }
  }
}

function protectLinks(
  field: keyof typeof serviceRelations,
  config: Fields,
  old: Fields,
  next: Fields,
  now?: Fields,
) {
  const { key } = serviceRelations[field];
  const remaining = new Set((next[field] as Links).map((link) => link[key]));
  const removed = new Set(
    (old[field] as Links)
      .map((link) => link[key])
      .filter((value) => !remaining.has(value)),
  );
  const past = config[field] as Links;
  if (!past.some((link) => removed.has(link[key]))) return;
  const kept = past.filter((link) => !removed.has(link[key]));
  const restored = new Set(kept.map((link) => link[key]));
  config[field] = [
    ...kept,
    ...((now?.[field] ?? []) as Links).filter(
      (link) => !restored.has(link[key]),
    ),
  ];
}
