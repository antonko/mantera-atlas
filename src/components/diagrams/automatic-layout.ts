import ELK from 'elkjs/lib/elk.bundled.js';
import type {
  DiagramObject,
  DiagramRelation,
  Point,
} from '@/server/domain/diagram-layout';
import { hostGroupKey } from '@/server/domain/host-group';
import { serviceFrames } from './frames';
import { improveLayout } from './layout-quality';
import { gap } from './orthogonal-path';
import {
  frameBounds,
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
  const members = graph.nodes.filter((n) => n.member).map((n) => n.id);
  if (!members.length) return {};
  const auto = await layered(graph);
  const storage = Math.max(...members.map((id) => auto[id].x)) + width + 130;
  const outside = graph.nodes.some((n) => n.kind === 'DataResource')
    ? storage + width + 100
    : storage;
  for (const n of graph.nodes)
    if (!n.member) auto[n.id].x = n.kind === 'DataResource' ? storage : outside;
  const initial = restorePositions(graph.nodes, auto);
  const frames = [{ key: 'product', label: '', members }];
  return improveLayout(initial, graph.edges, frames, function* (conflicts) {
    if (!conflicts.size) return;
    const external = graph.nodes
      .filter((n) => !n.member)
      .sort(
        (a, b) => Number(conflicts.has(b.id)) - Number(conflicts.has(a.id)),
      );
    for (const [i, a] of external.entries()) {
      if (!conflicts.has(a.id)) break;
      for (const b of external.slice(i + 1)) {
        if (initial[a.id].x !== initial[b.id].x) continue;
        yield {
          positions: {
            ...initial,
            [a.id]: initial[b.id],
            [b.id]: initial[a.id],
          },
        };
      }
    }
    const bounds = frameBounds(members.map((id) => initial[id]));
    for (const { id } of external) {
      if (!conflicts.has(id)) break;
      const sources = graph.edges
        .filter((e) => e.target === id)
        .map((e) => initial[e.source]);
      if (!sources.length) continue;
      const x = sources.reduce((sum, p) => sum + p.x, 0) / sources.length;
      const y = sources.reduce((sum, p) => sum + p.y, 0) / sources.length;
      for (const point of [
        { x: bounds.x + framePadding.side - width - 132, y },
        { x, y: bounds.y - height - 48 },
        { x, y: bounds.y + bounds.height + 48 },
      ]) {
        yield {
          positions: { ...initial, [id]: snapDiagramPoint(point) },
          outsideColumn: true,
        };
      }
    }
  });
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
  return improveLayout(
    positions,
    edges,
    serviceFrames(nodes),
    function* (conflicts) {
      const shift = (group: DiagramObject[], x: number, y: number) => {
        const next = { ...positions };
        group.forEach((n, i) => {
          next[n.id] = snapDiagramPoint({ x, y: y + i * row });
        });
        return { positions: next };
      };
      const step = row + framePadding.top + framePadding.bottom;
      // Сосед внутри своей рамки может перекрывать выход к дальним группам.
      // Оставляем по зазору от края карточки и от порта дальней группы.
      const clearance = step + 2 * gap;
      if (conflicts.size)
        for (const group of ownNeighbors.values()) {
          for (const sign of [-1, 1])
            yield shift(
              group,
              positions[group[0].id].x,
              sign * clearance - (sign < 0 ? (group.length - 1) * row : 0),
            );
        }
      const ordered = neighbors.toSorted(
        (a, b) =>
          Number(b.some((n) => conflicts.has(n.id))) -
          Number(a.some((n) => conflicts.has(n.id))),
      );
      for (const group of ordered) {
        if (
          !group.some((n) => incoming.has(n.id)) ||
          !group.some((n) => outgoing.has(n.id))
        )
          continue;
        const sign = positions[group[0].id].x > 0 ? -1 : 1;
        const x = sign * column * (ownNeighbors.has(sign) ? 2 : 1);
        yield shift(group, x, -(group.length - 1) * row);
        if (group.length > 1) yield shift(group, x, 0);
      }
      const ys = own.map((n) => positions[n.id].y);
      for (const group of ordered) {
        const y = positions[group[0].id].y;
        if (
          !conflicts.size &&
          Math.abs(y) < column &&
          Math.abs(y + (group.length - 1) * row) < column
        )
          continue;
        yield shift(
          group,
          0,
          Math.min(...ys) - step - (group.length - 1) * row,
        );
        yield shift(group, 0, Math.max(...ys) + step);
      }
    },
  );
}
