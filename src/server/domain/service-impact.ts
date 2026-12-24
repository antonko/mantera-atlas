import type { Pool } from 'pg';
import { DomainError } from './errors';
import { slugSchema, uuidSchema } from './hosting-schema';

const strengthLabels = [
  'обязательная',
  'неизвестно',
  'через optional',
] as const;
export type ImpactStrength = (typeof strengthLabels)[number];
export type ImpactTeam = { id: string; name: string; slug: string };
export type ImpactNode = {
  environment?: string;
  id: string;
  name: string;
  slug: string;
  path: string[];
  strength: ImpactStrength;
  team: ImpactTeam | null;
};
export type ServiceImpact = {
  source: {
    id: string;
    name: string;
    slug: string;
    archived: boolean;
    team: ImpactTeam | null;
  };
  groups: { product: ImpactNode | null; services: ImpactNode[] }[];
};

type ServiceRow = {
  environment: string;
  node_id: string;
  id: string;
  name: string;
  slug: string;
  archived_at: Date | null;
  product_id: string | null;
  team_id: string | null;
  team_name: string | null;
  team_slug: string | null;
};
type ProductRow = {
  id: string;
  name: string;
  slug: string;
  archived_at: Date | null;
  team_id: string | null;
  team_name: string | null;
  team_slug: string | null;
};
type Step = { kind: 'service' | 'product'; id: string };
type Route = { penalty: number; length: number; path: Step[] };

function teamOf(row: {
  team_id: string | null;
  team_name: string | null;
  team_slug: string | null;
}): ImpactTeam | null {
  if (!row.team_id || !row.team_name || !row.team_slug) return null;
  return { id: row.team_id, name: row.team_name, slug: row.team_slug };
}

function compareRoute(left: Route, right: Route) {
  return left.penalty - right.penalty || left.length - right.length;
}

function nextPenalty(current: number, required: boolean | null) {
  if (required === false) return 2;
  if (required === null) return Math.max(current, 1);
  return current;
}

function byName(left: { name: string }, right: { name: string }) {
  return left.name.localeCompare(right.name, 'ru');
}

function serviceStep(route: Route) {
  const step = route.path.at(-1);
  return step?.kind === 'service' ? step.id : null;
}

export async function getServiceImpact(
  pool: Pool,
  id: string,
  environment?: string,
): Promise<ServiceImpact> {
  const sourceId = uuidSchema.parse(id);
  const code =
    slugSchema.optional().parse(environment) ??
    (
      await pool.query<{ environment: string }>(
        "SELECT environment FROM service_environments WHERE service_id=$1 ORDER BY environment='production' DESC,environment LIMIT 1",
        [sourceId],
      )
    ).rows[0]?.environment;
  const serviceId = sourceId + '/' + code;
  const [serviceRows, productRows, edgeRows] = await Promise.all([
    pool.query<ServiceRow>(
      `SELECT s.id, se.environment,s.id::text || '/' || se.environment AS node_id, CASE WHEN se.environment=$1 THEN s.name ELSE s.name || ' · ' || se.environment END AS name, s.slug, s.archived_at, s.product_id,
              t.id AS team_id, t.name AS team_name, t.slug AS team_slug
       FROM services s JOIN service_environments se ON se.service_id=s.id
       LEFT JOIN products p ON p.id = s.product_id AND p.archived_at IS NULL
       LEFT JOIN teams t ON t.id = COALESCE(s.owner_team_id, p.owner_team_id) AND t.archived_at IS NULL WHERE s.archived_at IS NULL`,
      [code],
    ),
    pool.query<ProductRow>(
      `SELECT p.id, p.name, p.slug, p.archived_at,
              t.id AS team_id, t.name AS team_name, t.slug AS team_slug
       FROM products p
       LEFT JOIN teams t ON t.id = p.owner_team_id AND t.archived_at IS NULL WHERE p.archived_at IS NULL`,
    ),
    pool.query<{
      source_id: string;
      target_id: string;
      required: boolean | null;
    }>(
      `SELECT source_id::text || '/' || environment AS source_id, target_id::text || '/' || target_environment AS target_id, required FROM graph_edges
       WHERE relation_type = 'depends_on'
         AND source_type = 'Service' AND target_type = 'Service'`,
    ),
  ]);
  const services = new Map(serviceRows.rows.map((row) => [row.node_id, row]));
  const products = new Map(productRows.rows.map((row) => [row.id, row]));
  const source = services.get(serviceId);
  if (!source)
    throw new DomainError(404, {
      code: 'NOT_FOUND',
      message: 'Сервис не найден',
    });

  const dependents = new Map<
    string,
    { id: string; required: boolean | null }[]
  >();
  for (const edge of edgeRows.rows) {
    const dependent = services.get(edge.source_id);
    if (!dependent || dependent.archived_at) continue;
    const list = dependents.get(edge.target_id) ?? [];
    list.push({ id: edge.source_id, required: edge.required });
    dependents.set(edge.target_id, list);
  }
  for (const list of dependents.values())
    list.sort((left, right) => (left.id < right.id ? -1 : 1));

  // ponytail: очередь массивом до нескольких тысяч рёбер; дальше вынести обход в SQL
  const best = new Map<string, Route>();
  const queue: Route[] = [];
  const push = (route: Route) => {
    const stepId = serviceStep(route);
    if (!stepId || stepId === serviceId) return;
    const service = services.get(stepId);
    if (!service || service.archived_at) return;
    const known = best.get(stepId);
    if (known && compareRoute(known, route) <= 0) return;
    best.set(stepId, route);
    queue.push(route);
  };
  const expand = (route: Route) => {
    const stepId = serviceStep(route);
    if (!stepId) return;
    for (const edge of dependents.get(stepId) ?? []) {
      if (
        route.path.some(
          (item) => item.kind === 'service' && item.id === edge.id,
        )
      )
        continue;
      push({
        penalty: nextPenalty(route.penalty, edge.required),
        length: route.length + 1,
        path: [...route.path, { kind: 'service', id: edge.id }],
      });
    }
  };
  expand({
    penalty: 0,
    length: 0,
    path: [{ kind: 'service', id: serviceId }],
  });
  while (queue.length > 0) {
    queue.sort(compareRoute);
    const route = queue.shift();
    if (!route) break;
    const stepId = serviceStep(route);
    if (!stepId || best.get(stepId) !== route) continue;
    expand(route);
  }

  const reachedProducts = new Map<string, Route>();
  const considerProduct = (route: Route) => {
    const stepId = serviceStep(route);
    if (!stepId) return;
    const productId = services.get(stepId)?.product_id;
    if (!productId) return;
    const product = products.get(productId);
    if (!product || product.archived_at) return;
    const next = {
      penalty: route.penalty,
      length: route.length + 1,
      path: [...route.path, { kind: 'product' as const, id: productId }],
    };
    const known = reachedProducts.get(productId);
    if (known && compareRoute(known, next) <= 0) return;
    reachedProducts.set(productId, next);
  };
  considerProduct({
    penalty: 0,
    length: 0,
    path: [{ kind: 'service', id: serviceId }],
  });
  for (const route of best.values()) considerProduct(route);

  const names = (path: Step[]) =>
    path.map((step) =>
      step.kind === 'service'
        ? (services.get(step.id)?.name ?? '')
        : (products.get(step.id)?.name ?? ''),
    );
  const node = (
    row: { id: string; name: string; slug: string; environment?: string },
    route: Route,
    team: ImpactTeam | null,
  ): ImpactNode => ({
    id: row.id,
    ...(row.environment && { environment: row.environment }),
    name: row.name,
    slug: row.slug,
    path: names(route.path),
    strength: strengthLabels[route.penalty] ?? 'неизвестно',
    team,
  });

  const servicesByProduct = new Map<string | null, ImpactNode[]>();
  for (const route of best.values()) {
    const stepId = serviceStep(route);
    const service = stepId ? services.get(stepId) : undefined;
    if (!service) continue;
    const product = service.product_id
      ? products.get(service.product_id)
      : undefined;
    const key = product && !product.archived_at ? product.id : null;
    const list = servicesByProduct.get(key) ?? [];
    list.push(node(service, route, teamOf(service)));
    servicesByProduct.set(key, list);
  }

  const groups = [...reachedProducts.entries()]
    .map(([productId, route]) => {
      const product = products.get(productId);
      return {
        product: product ? node(product, route, teamOf(product)) : null,
        services: (servicesByProduct.get(productId) ?? []).sort(byName),
      };
    })
    .sort((left, right) =>
      byName(left.product ?? { name: '' }, right.product ?? { name: '' }),
    );
  const unowned = servicesByProduct.get(null);
  if (unowned?.length)
    groups.push({ product: null, services: unowned.sort(byName) });

  return {
    source: {
      id: source.id,
      name: source.name,
      slug: source.slug,
      archived: source.archived_at !== null,
      team: teamOf(source),
    },
    groups,
  };
}
