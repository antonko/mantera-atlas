import type { Pool } from 'pg';
import { z } from 'zod';
import { getArchitecture } from '@/server/db/architecture';
import { architectureMinZoom, type Placement } from './architecture';
import type { WebContext } from './catalog';
import { diagramPoint, layoutSchema } from './diagram-layout';
import { DomainError } from './errors';

const schema = layoutSchema.extend({
  viewport: layoutSchema.shape.viewport.extend({
    zoom: z.number().min(architectureMinZoom).max(3),
  }),
  positions: z.record(z.string().max(128), diagramPoint),
});
export async function saveArchitectureLayout(
  pool: Pool,
  expected: number,
  input: unknown,
  author: WebContext,
  environment = 'production',
) {
  z.number().int().nonnegative().parse(expected);
  const layout = schema.parse(input);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    // Сериализует и первое сохранение, когда строки диаграммы ещё нет.
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtext('atlas:architecture-layout'))",
    );
    const current = await getArchitecture(db, environment);
    const ids: string[] = [];
    function visit(node: Placement) {
      ids.push(node.id);
      node.children.forEach(visit);
    }
    current.sites.forEach(visit);
    if (
      expected !== current.revision ||
      ids.length !== Object.keys(layout.positions).length ||
      ids.some((id) => !layout.positions[id])
    )
      throw new DomainError(409, {
        code: 'REVISION_CONFLICT',
        message: 'Схема изменилась. Загрузите актуальную версию.',
      });
    const {
      rows: [row],
    } = await db.query(
      `INSERT INTO diagrams(object_id,viewport,settings,environment) VALUES(NULL,$1,$2,$3)
      ON CONFLICT (environment) WHERE object_id IS NULL DO UPDATE SET revision=diagrams.revision+1,viewport=excluded.viewport,settings=excluded.settings,updated_at=now() RETURNING id,revision`,
      [layout.viewport, { positions: layout.positions }, environment],
    );
    await db.query(
      `INSERT INTO audit_events(transaction_id,diagram_id,action,origin,actor_kind,revision,changed_fields,before,after,actor_user_id,actor_label,environment)
      VALUES(gen_random_uuid(),$1,$2,'web','user',$3,ARRAY['positions','viewport'],$4,$5,$6,$7,$8)`,
      [
        row.id,
        expected ? 'update' : 'create',
        row.revision,
        current.layout,
        layout,
        author.actor_user_id,
        author.actor_label,
        environment,
      ],
    );
    await db.query('COMMIT');
    return Number(row.revision);
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}
