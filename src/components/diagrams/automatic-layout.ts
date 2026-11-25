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
export function arrangeService({ nodes }: { nodes: DiagramObject[] }) {
  const positions: Record<string, Point> = {};
  const center = nodes.find((node) => node.center);
  if (!center) return positions;
  const groupKey = (node: DiagramObject) => hostGroupKey(node) ?? node.id;
  const groups = Map.groupBy(nodes, groupKey);
  const own = groups.get(groupKey(center)) ?? [];
  groups.delete(groupKey(center));
  const row = height + 36;
  const column = width + 132;
  function place(group: DiagramObject[], x: number, y: number) {
    group.forEach((node, i) => {
      positions[node.id] = snapDiagramPoint({ x, y: y + i * row });
    });
  }
  place([center, ...own.filter((node) => node !== center)], 0, 0);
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
    const side = heights[0] <= heights[1] ? 0 : 1;
    const framed = !!hostGroupKey(group[0]);
    const top = heights[side] + (framed ? framePadding.top : 0);
    sides[side].push({ group, top });
    heights[side] =
      top + group.length * row + (framed ? framePadding.bottom : 0);
  }
  for (const [side, stack] of sides.entries()) {
    if (!stack.length) continue;
    if (side === 1 && nodes.length === 3) {
      place(stack[0].group, 0, row + framePadding.bottom + framePadding.top);
      continue;
    }
    const anchor = stack[Math.floor((stack.length - 1) / 2)].top;
    for (const { group, top } of stack)
      place(group, side === 0 ? column : -column, top - anchor);
  }
  return positions;
}
