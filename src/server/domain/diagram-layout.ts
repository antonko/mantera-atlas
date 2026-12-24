import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { WebContext } from './catalog';
import type {
  dataResourceKinds,
  hostRuntimes,
  serviceKinds,
  serviceWebExposures,
} from './catalog-schema';
import { DomainError } from './errors';

const coordinate = z.number().min(-10_000_000).max(10_000_000);
export const diagramPoint = z.strictObject({ x: coordinate, y: coordinate });
export const canvasSize = z.strictObject({
  width: z.number().positive(),
  height: z.number().positive(),
});
export const layoutSchema = z.strictObject({
  positions: z.record(z.uuid(), diagramPoint),
  viewport: diagramPoint.extend({
    canvas: canvasSize.optional(),
    zoom: z.number().min(0.05).max(3),
  }),
});
export type Point = z.infer<typeof diagramPoint>;
export type DiagramLayout = z.infer<typeof layoutSchema>;
export type ServicePlacement = {
  id: string;
  name: string;
  kind: 'host' | 'cluster';
  runtime: (typeof hostRuntimes)[number] | 'kubernetes' | null;
};
export type DiagramObject = {
  id: string;
  name: string;
  slug: string;
  kind: 'Service' | 'ExternalSystem' | 'DataResource';
  member: boolean;
  environment?: string | null;
  service_id?: string | null;
  center?: boolean;
  product_name: string | null;
  service_kind: (typeof serviceKinds)[number] | null;
  web_exposure: (typeof serviceWebExposures)[number] | null;
  data_kind: (typeof dataResourceKinds)[number] | null;
  runtime?: (typeof hostRuntimes)[number] | 'kubernetes' | null;
  placements?: ServicePlacement[];
  links: { title: string; url: string }[];
};
export type DiagramCardData = Pick<
  DiagramObject,
  | 'id'
  | 'name'
  | 'slug'
  | 'kind'
  | 'service_kind'
  | 'data_kind'
  | 'environment'
  | 'web_exposure'
  | 'links'
> &
  Partial<Pick<DiagramObject, 'member' | 'center' | 'product_name'>>;
export type DiagramRelation = {
  source: string;
  target: string;
  relation: 'depends_on' | 'integrates_with' | 'uses';
  purpose?: string | null;
};
export type DiagramSnapshot = {
  nodes: { id: string }[];
  revision: number;
  layout: DiagramLayout | null;
};

export async function saveDiagramLayout(
  pool: Pool,
  lock: 'products' | 'services',
  objectId: string,
  expected: number,
  input: unknown,
  author: WebContext,
  read: (
    db: Pool | PoolClient,
    id: string,
    environment: string,
  ) => Promise<DiagramSnapshot>,
  environment: string,
) {
  const id = z.uuid().parse(objectId);
  z.number().int().nonnegative().parse(expected);
  const layout = layoutSchema.parse(input);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(
      lock === 'products'
        ? 'SELECT id FROM products WHERE id=$1 FOR UPDATE'
        : 'SELECT id FROM services WHERE id=$1 FOR UPDATE',
      [id],
    );
    const current = await read(db, id, environment);
    if (
      current.revision !== expected ||
      Object.keys(layout.positions).length !== current.nodes.length ||
      current.nodes.some((node) => !layout.positions[node.id])
    )
      throw new DomainError(409, {
        code: 'REVISION_CONFLICT',
        message: 'Схема изменилась. Загрузите актуальную версию.',
      });
    const {
      rows: [diagram],
    } = await db.query(
      `INSERT INTO diagrams(object_id,viewport,environment) VALUES ($1,$2,$3)
      ON CONFLICT(object_id,environment) DO UPDATE SET revision=diagrams.revision+1, viewport=excluded.viewport, updated_at=now()
      RETURNING id,revision`,
      [id, layout.viewport, environment],
    );
    await db.query('DELETE FROM diagram_nodes WHERE diagram_id=$1', [
      diagram.id,
    ]);
    await db.query(
      `INSERT INTO diagram_nodes(diagram_id,node_key,object_id,x,y)
      SELECT $1,'object:'||key,key::uuid,(value->>'x')::float8,(value->>'y')::float8 FROM jsonb_each($2)`,
      [diagram.id, layout.positions],
    );
    await db.query(
      `INSERT INTO audit_events(transaction_id,diagram_id,action,origin,actor_kind,revision,changed_fields,before,after,actor_user_id,actor_label,environment)
      VALUES(gen_random_uuid(),$1,$2,'web','user',$3,ARRAY['positions','viewport'],$4,$5,$6,$7,$8)`,
      [
        diagram.id,
        expected ? 'update' : 'create',
        diagram.revision,
        current.layout,
        layout,
        author.actor_user_id,
        author.actor_label,
        environment,
      ],
    );
    await db.query('COMMIT');
    return Number(diagram.revision);
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}
