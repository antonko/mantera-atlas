import type { DiagramRelation, Point } from '@/server/domain/diagram-layout';
import { type Box, gap, route } from './orthogonal-path';
import { height as cardHeight, width as cardWidth } from './positions';

function svgPath(points: Point[]) {
  return points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
}

type Side = 'left' | 'right' | 'top' | 'bottom';

function horizontal(side: Side) {
  return side === 'left' || side === 'right';
}
function stub(p: Point, side: Side): Point {
  return {
    x: p.x + (side === 'right' ? gap : side === 'left' ? -gap : 0),
    y: p.y + (side === 'bottom' ? gap : side === 'top' ? -gap : 0),
  };
}
const opposite: Record<Side, Side> = {
  left: 'right',
  right: 'left',
  top: 'bottom',
  bottom: 'top',
};
type Endpoint = {
  node: Point;
  side: Side;
  offset: number;
  desired: number;
  single: boolean;
};

const relationLabels = {
  depends_on: 'зависит от',
  integrates_with: 'интегрируется с',
  uses: 'использует',
};

function labelPosition(path: Point[], label: string, occupied: Box[]) {
  // Резервируем место под подпись по обе стороны от линии.
  const w = label.length * 7.5 + 10,
    h = 22;
  const segments = path
    .slice(1)
    .map((b, i) => {
      const a = path[i];
      const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
      return { a, b, room: length - (a.y === b.y ? w : h) };
    })
    .sort((a, b) => b.room - a.room);
  for (const { a, b } of segments) {
    for (const t of [0.5, 0.3, 0.7]) {
      const x = a.x + (b.x - a.x) * t,
        y = a.y + (b.y - a.y) * t;
      if (
        occupied.some(
          (p) =>
            x + w / 2 > p.x &&
            x - w / 2 < p.x + p.width &&
            y + h / 2 > p.y &&
            y - h / 2 < p.y + p.height,
        )
      )
        continue;
      occupied.push({ x: x - w / 2, y: y - h / 2, width: w, height: h });
      return { x, y };
    }
  }
  // Когда после ручного перемещения места нет, текст остаётся в подсказке стрелки.
  return undefined;
}

export function routeRelations(
  locations: Record<string, Point>,
  relations: DiagramRelation[],
  headers: Box[] = [],
  { width, height } = { width: cardWidth, height: cardHeight },
) {
  function port(node: Point, side: Side, offset: number): Point {
    if (horizontal(side))
      return { x: node.x + (side === 'right' ? width : 0), y: offset };
    return { x: offset, y: node.y + (side === 'bottom' ? height : 0) };
  }

  const boxes = [
    ...Object.values(locations).map((p) => ({ ...p, width, height })),
    ...headers,
  ];
  const groups = new Map<string, Endpoint[]>();
  function endpoint(id: string, side: Side, neighbor: Point) {
    const node = locations[id];
    const desired = horizontal(side)
      ? neighbor.y + height / 2
      : neighbor.x + width / 2;
    const end = { node, side, desired, offset: 0, single: false };
    const key = `${id}:${side}`;
    const group = groups.get(key);
    if (group) group.push(end);
    else groups.set(key, [end]);
    return end;
  }
  const pairs = relations.map((relation) => {
    const a = locations[relation.source],
      b = locations[relation.target];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const side: Side =
      Math.abs(dx) - width >= Math.abs(dy) - height
        ? dx >= 0
          ? 'right'
          : 'left'
        : dy >= 0
          ? 'bottom'
          : 'top';
    return {
      relation,
      a: endpoint(relation.source, side, b),
      b: endpoint(relation.target, opposite[side], a),
    };
  });
  const origin = (e: Endpoint) => (horizontal(e.side) ? e.node.y : e.node.x);
  const span = (e: Endpoint) => (horizontal(e.side) ? height : width);
  for (const group of groups.values()) {
    group.sort((a, b) => a.desired - b.desired);
    group.forEach((e, i) => {
      e.single = group.length === 1;
      const spacing = Math.min(20, (span(e) - 2 * gap) / group.length);
      e.offset =
        origin(e) + span(e) / 2 + (i - (group.length - 1) / 2) * spacing;
    });
  }
  function align(e: Endpoint, offset: number) {
    if (e.single)
      e.offset = Math.max(
        origin(e) + gap,
        Math.min(origin(e) + span(e) - gap, offset),
      );
  }
  const previous: Point[][] = [];
  const occupied = [...boxes];
  return pairs.map(({ relation, a, b }) => {
    const common = (a.offset + b.offset) / 2;
    align(a, b.single ? common : b.offset);
    align(b, a.offset);
    const start = port(a.node, a.side, a.offset),
      end = port(b.node, b.side, b.offset);
    const path = route(
      start,
      end,
      stub(start, a.side),
      stub(end, b.side),
      boxes,
      previous,
    );
    previous.push(path);
    const label = relationLabels[relation.relation];
    return {
      relation,
      path,
      svg: svgPath(path),
      label,
      labelAt: labelPosition(path, label, occupied),
    };
  });
}
