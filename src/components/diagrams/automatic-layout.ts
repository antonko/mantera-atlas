import ELK from 'elkjs/lib/elk.bundled.js';
import type {
  DiagramObject,
  DiagramRelation,
  Point,
} from '@/server/domain/diagram-layout';
import { hostGroupKey } from '@/server/domain/host-group';
import {
  framePadding,
  height,
  restorePositions,
  snapDiagramPoint,
  width,
} from './positions';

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
      'elk.layered.spacing.nodeNodeBetweenLayers': '132',
      'elk.layered.nodePlacement.favorStraightEdges': 'true',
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

// Рецепт сервиса — звезда. Целые группы площадок размещаем вокруг её центра.
export function arrangeService({
  nodes,
  edges,
}: {
  nodes: DiagramObject[];
  edges: DiagramRelation[];
}) {
  const positions: Record<string, Point> = {};
  const center = nodes.find((node) => node.center);
  if (!center) return positions;
  const groupKey = (node: DiagramObject) => hostGroupKey(node) ?? node.id;
  const groups = Map.groupBy(nodes, groupKey);
  const own = groups.get(groupKey(center)) ?? [];
  groups.delete(groupKey(center));
  const incoming = new Set(
    edges
      .filter((edge) => edge.target === center.id)
      .map((edge) => edge.source),
  );
  const outgoing = new Set(
    edges
      .filter((edge) => edge.source === center.id)
      .map((edge) => edge.target),
  );
  const direction = (node: DiagramObject) =>
    Number(outgoing.has(node.id)) - Number(incoming.has(node.id));
  const row = height + 36;
  const column = width + 132;
  function place(group: DiagramObject[], x: number, y: number) {
    group.forEach((node, i) => {
      positions[node.id] = snapDiagramPoint({ x, y: y + i * row });
    });
  }
  place([center], 0, 0);
  const ownNeighbors = Map.groupBy(
    own.filter((node) => node !== center),
    (node) => (direction(node) < 0 ? -1 : 1),
  );
  for (const [side, group] of ownNeighbors)
    place(group, side * column, -Math.floor((group.length - 1) / 2) * row);
  const neighbors = [...groups.values()].sort(
    (a, b) =>
      b.length - a.length ||
      Number(!!hostGroupKey(b[0])) - Number(!!hostGroupKey(a[0])),
  );
  // Высота колонок включает рамки. Один из рядов выравниваем с центром,
  // чтобы хотя бы ближайшая связь шла прямо к соседу.
  const sides = [[], []] as { group: DiagramObject[]; top: number }[][];
  const heights = [0, 0];
  for (const group of neighbors) {
    const balance = group.reduce((sum, node) => sum + direction(node), 0);
    const side =
      balance === 0 ? Number(heights[0] > heights[1]) : Number(balance < 0);
    const framed = !!hostGroupKey(group[0]);
    const top = heights[side] + (framed ? framePadding.top : 0);
    sides[side].push({ group, top });
    heights[side] =
      top + group.length * row + (framed ? framePadding.bottom : 0);
  }
  for (const [side, stack] of sides.entries()) {
    if (!stack.length) continue;
    const sign = side === 0 ? 1 : -1;
    const x = sign * column * (ownNeighbors.has(sign) ? 2 : 1);
    const anchor = stack[Math.floor((stack.length - 1) / 2)].top;
    for (const { group, top } of stack) place(group, x, top - anchor);
  }
  return positions;
}
