import ELK from 'elkjs/lib/elk.bundled.js';
import { hostGroupKey } from '@/server/domain/host-group';
import type {
  DiagramObject,
  DiagramRelation,
  Point,
} from '@/server/domain/product-diagram';
import { height, restorePositions, width } from './positions';

async function layered(graph: {
  nodes: DiagramObject[];
  edges: DiagramRelation[];
}) {
  const layout = await new ELK().layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.spacing.nodeNode': '40',
      'elk.layered.spacing.nodeNodeBetweenLayers': '100',
      'elk.separateConnectedComponents': 'false',
    },
    children: graph.nodes.map((n) => ({ id: n.id, width, height })),
    edges: graph.edges.map((e) => ({
      id: e.source + e.target,
      sources: [e.source],
      targets: [e.target],
    })),
  });
  return Object.fromEntries(
    (layout.children ?? []).map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]),
  );
}

export async function automaticLayout(graph: {
  nodes: DiagramObject[];
  edges: DiagramRelation[];
}) {
  const auto = await layered(graph);
  const storage =
    Math.max(...graph.nodes.filter((n) => n.member).map((n) => auto[n.id].x)) +
    width +
    130;
  const outside = graph.nodes.some((n) => n.kind === 'DataResource')
    ? storage + width + 100
    : storage;
  for (const n of graph.nodes)
    if (!n.member) auto[n.id].x = n.kind === 'DataResource' ? storage : outside;
  return restorePositions(graph.nodes, auto);
}

function column(node: DiagramObject, centerKey: string | null) {
  if (node.kind === 'Service') {
    const key = hostGroupKey(node);
    return node.center || (key && key === centerKey) ? 0 : 1;
  }
  if (node.kind === 'ExternalDependency') return 2;
  return 3;
}

export async function arrangeService(graph: {
  nodes: DiagramObject[];
  edges: DiagramRelation[];
}) {
  const elk = await layered(graph);
  const center = graph.nodes.find((node) => node.center);
  const centerKey = center ? hostGroupKey(center) : null;
  const columns = new Map<number, DiagramObject[]>();
  for (const node of graph.nodes) {
    const key = column(node, centerKey);
    columns.set(key, [...(columns.get(key) ?? []), node]);
  }
  const auto: Record<string, Point> = {};
  for (const [columnIndex, list] of columns) {
    const ordered = list.toSorted((a, b) => {
      const group = (hostGroupKey(a) ?? a.id).localeCompare(
        hostGroupKey(b) ?? b.id,
      );
      return (
        group || elk[a.id].y - elk[b.id].y || a.slug.localeCompare(b.slug, 'ru')
      );
    });
    let y = 0;
    let previous: string | null = null;
    for (const node of ordered) {
      const key = hostGroupKey(node);
      if (previous !== null && key !== previous) y += 88;
      auto[node.id] = { x: columnIndex * (width + 180), y };
      y += height + 36;
      previous = key;
    }
  }
  return restorePositions(graph.nodes, auto);
}
