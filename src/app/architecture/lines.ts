import type { Box } from '@/components/diagrams/orthogonal-path';
import { height, width } from '@/components/diagrams/positions';
import { relationPorts } from '@/components/diagrams/route';
import type { Point } from '@/server/domain/diagram-layout';
import { header, type LayoutItem } from './frame-geometry';
import type { ArchitectureLayout } from './layout-graph';
import type { Ports } from './routing-grid';

function crosses(a: Point, b: Point, box: Box) {
  return (
    Math.max(a.x, b.x) > box.x &&
    Math.min(a.x, b.x) < box.x + box.width &&
    Math.max(a.y, b.y) > box.y &&
    Math.min(a.y, b.y) < box.y + box.height
  );
}

export function intersects(path: Point[], box: Box) {
  for (let i = 1; i < path.length; i++)
    if (crosses(path[i - 1], path[i], box)) return true;
  return false;
}

// Ортогональный сегмент обрезается по одной оси. Отдельные видимые
// фрагменты нельзя соединять, если линия покинула полотно и вернулась.
export function clipPath(path: Point[], box: Box) {
  const right = box.x + box.width,
    bottom = box.y + box.height;
  const coords = (p: Point) =>
    Math.max(box.x, Math.min(right, p.x)) +
    ' ' +
    Math.max(box.y, Math.min(bottom, p.y));
  let d = '';
  let continuing = false;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    if (!crosses(a, b, box)) {
      continuing = false;
      continue;
    }
    if (!continuing) d += 'M' + coords(a);
    d += 'L' + coords(b);
    continuing = b.x > box.x && b.x < right && b.y > box.y && b.y < bottom;
  }
  return { d, arrow: continuing };
}

type Line = {
  id: string;
  ports: Ports;
  caption: string;
  dashed: boolean;
  path: Point[];
  precise: boolean;
};
export type Drawing = { lines: Line[]; boxes: Map<string, Box> };

export function drawLines(
  layout: ArchitectureLayout,
  geometry: Pick<LayoutItem, 'width' | 'position'>[],
  previous?: Drawing,
): Drawing {
  const boxes = new Map<string, Box>();
  const changed: Box[] = [];
  const leaves: Record<string, Point> = {};
  const names = new Map<string, string>();
  for (const [i, n] of layout.nodes.entries()) {
    const parent = n.parentId ? boxes.get(n.parentId) : undefined;
    const { position: p, width: w } = geometry[i];
    const point = { x: p.x + (parent?.x ?? 0), y: p.y + (parent?.y ?? 0) };
    const card =
      n.object?.kind === 'Service' || n.object?.kind === 'DataResource';
    if (card) leaves[n.id] = point;
    if (n.object) names.set(n.id, n.object.name);
    const box = {
      ...point,
      width: card ? width : w,
      height: card ? height : header,
    };
    boxes.set(n.id, box);
    const old = previous?.boxes.get(n.id);
    if (
      !old ||
      old.x !== box.x ||
      old.y !== box.y ||
      old.width !== box.width ||
      old.height !== box.height
    )
      changed.push(box);
  }
  const lines = relationPorts(leaves, layout.lines).map(
    ({ relation, ...ports }, i) => {
      const { source, target, purpose } = relation;
      const id = relation.relation + ':' + source + '>' + target;
      const caption =
        names.get(source) +
        ' → ' +
        names.get(target) +
        (purpose ? ' · ' + purpose : '');
      const prior = previous?.lines[i];
      if (
        prior?.precise &&
        prior.id === id &&
        samePorts(ports, prior.ports) &&
        !changed.some((box) => intersects(prior.path, box))
      )
        return prior.caption === caption ? prior : { ...prior, caption };
      const { start, from, to, end } = ports;
      const path = [start, from, { x: from.x, y: to.y }, to, end];
      return {
        id,
        caption,
        dashed: relation.relation === 'depends_on',
        ports,
        path,
        precise: false,
      };
    },
  );
  return { lines, boxes };
}
function samePorts(a: Ports, b: Ports) {
  return (['start', 'end', 'from', 'to'] as const).every(
    (k) => a[k].x === b[k].x && a[k].y === b[k].y,
  );
}
