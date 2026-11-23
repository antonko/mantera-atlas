import ELK from 'elkjs/lib/elk.bundled.js';
import type {
  DiagramObject,
  DiagramRelation,
} from '@/server/domain/product-diagram';
import { height, restorePositions, width } from './positions';
export async function automaticLayout(graph: {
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
  const auto = Object.fromEntries(
    (layout.children ?? []).map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]),
  );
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
