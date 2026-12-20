import ELK, {
  type ElkExtendedEdge,
  type ElkNode,
} from 'elkjs/lib/elk.bundled.js';
import { height, width } from '@/components/diagrams/positions';
import type {
  Placement,
  projectArchitecture,
} from '@/server/domain/architecture';
import {
  blockHeight,
  blockWidth,
  header,
  inset,
  type LayoutItem,
} from './frame-geometry';

const root = 'architecture';

// Кеш ограничен одной геометрией на процесс. Права, данные карточек,
// назначения связей и ручные позиции читаются заново при каждом запросе.
type Geometry = Omit<LayoutItem, 'object'>;
let cached: { key: string; geometry: Promise<Geometry[]> } | undefined;

export async function layoutGraph(
  graph: ReturnType<typeof projectArchitecture>,
) {
  const objects = new Map<string, Placement['object']>();
  const paths = new Map<string, readonly string[]>();
  const edgesByGroup = new Map<string, Map<string, ElkExtendedEdge>>();

  let startId: string | undefined;

  function collect(item: Placement, ancestors: readonly string[]) {
    const path = [...ancestors, item.id];
    paths.set(item.id, path);
    objects.set(item.id, item.object);
    if (
      item.object?.kind === 'KubernetesCluster' &&
      item.children.some((child) => child.object?.kind === 'Service')
    )
      startId ??= item.id;
    for (const child of item.children) collect(child, path);
  }

  for (const site of graph.sites) collect(site, [root]);
  // Связь между вложенными карточками влияет на расположение их рамок
  // там, где пути к карточкам расходятся.
  for (const edge of graph.relations) {
    const from = paths.get(edge.source);
    const to = paths.get(edge.target);
    if (!from || !to) continue;
    const split = from.findIndex((id, index) => id !== to[index]);
    if (split < 1 || !to[split]) continue;
    const group = from[split - 1];
    const source = from[split];
    const target = to[split];
    const edges = edgesByGroup.get(group) ?? new Map();
    const id = JSON.stringify([source, target]);
    edges.set(id, { id, sources: [source], targets: [target] });
    edgesByGroup.set(group, edges);
  }

  const key = JSON.stringify([
    Array.from(objects, ([id, o]) => [id, o?.kind]),
    graph.relations.map((r) => [r.source, r.target]),
  ]);
  if (cached?.key !== key) {
    const geometry = computeGeometry(graph.sites, edgesByGroup);
    cached = { key, geometry };
    geometry.catch(() => {
      if (cached?.geometry === geometry) cached = undefined;
    });
  }
  const nodes = (await cached.geometry).map((n) => ({
    ...n,
    object: objects.get(n.id),
  }));
  return {
    nodes,
    lines: graph.relations,
    startId:
      startId ??
      nodes.find((n) => n.object?.kind === 'Service')?.id ??
      graph.sites[0]?.id,
  };
}

async function computeGeometry(
  sites: Placement[],
  edgesByGroup: Map<string, Map<string, ElkExtendedEdge>>,
) {
  const nodes = new Map<string, Geometry>();
  const elk = new ELK();
  async function arrange(id: string, children: ElkNode[]): Promise<ElkNode> {
    const top = id === root ? inset : header + inset;
    if (children.length === 1) {
      const [child] = children;
      return {
        id,
        children: [{ ...child, x: inset, y: top }],
        width: (child.width ?? 0) + 2 * inset,
        height: (child.height ?? 0) + top + inset,
      };
    }
    const edges = Array.from(edgesByGroup.get(id)?.values() ?? []);
    const layoutOptions = {
      'elk.padding': `[top=${top},left=${inset},bottom=${inset},right=${inset}]`,
      'elk.spacing.nodeNode': id === root ? '40' : '24',
      'elk.aspectRatio': '1.6',
    };
    if (edges.length) {
      const layered = await elk.layout<ElkNode>({
        id,
        children,
        edges,
        layoutOptions: {
          ...layoutOptions,
          'elk.algorithm': 'layered',
          // Итоговые маршруты строит клиент. Здесь достаточно одного прохода
          // оптимизации порядка, особенно для связей между площадками.
          'elk.layered.thoroughness': '1',
          'elk.direction': 'RIGHT',
          'elk.layered.spacing.nodeNodeBetweenLayers': '56',
          'elk.spacing.componentComponent': '40',
          'elk.separateConnectedComponents': 'true',
        },
      });
      const w = layered.width ?? 0;
      const h = (layered.height ?? 0) - top;
      if (h <= w && w <= 3 * h) return layered;
      // При слишком длинном слое сохраняем порядок ELK слева направо,
      // но переносим блоки на несколько строк.
      const order = new Map(
        [...(layered.children ?? [])]
          .sort((a, b) => (a.x ?? 0) - (b.x ?? 0) || (a.y ?? 0) - (b.y ?? 0))
          .map((node, index) => [node.id, index]),
      );
      children.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    }
    return elk.layout<ElkNode>({
      id,
      children,
      layoutOptions: {
        ...layoutOptions,
        'elk.algorithm': 'rectpacking',
      },
    });
  }

  async function build(item: Placement, parentId?: string): Promise<Geometry> {
    const card =
      item.object?.kind === 'Service' || item.object?.kind === 'DataResource';
    const node: Geometry = {
      id: item.id,
      parentId,
      position: { x: 0, y: 0 },
      width: card ? width : blockWidth,
      height: card ? height : blockHeight,
    };
    nodes.set(node.id, node);
    if (item.children.length) {
      const bounds = await place(item.id, item.children);
      node.width = Math.max(node.width, bounds.width ?? 0);
      node.height = Math.max(node.height, bounds.height ?? 0);
    }
    return node;
  }

  async function place(id: string, placements: Placement[]) {
    const children = await Promise.all(
      placements.map((p) => build(p, id === root ? undefined : id)),
    );
    const bounds = await arrange(
      id,
      Array.from(children, ({ id, width, height }) => ({
        id,
        width,
        height,
      })),
    );
    for (const child of bounds.children ?? []) {
      const node = nodes.get(child.id);
      if (node) node.position = { x: child.x ?? 0, y: child.y ?? 0 };
    }
    return bounds;
  }

  if (sites.length) await place(root, sites);

  return Array.from(nodes.values());
}
export type ArchitectureLayout = Awaited<ReturnType<typeof layoutGraph>>;
