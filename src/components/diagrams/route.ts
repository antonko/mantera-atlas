import type { Point } from '@/server/domain/product-diagram';
import { height, width } from './positions';

export function svgPath(points: Point[]) {
  return points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
}

function intersections(path: Point[], previous: Point[][]) {
  let cost = 0;
  for (const other of previous) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      for (let j = 1; j < other.length; j++) {
        const c = other[j - 1],
          d = other[j];
        const overlapX =
          Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) -
          Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
        const overlapY =
          Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) -
          Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y));
        if (overlapX >= 0 && overlapY >= 0)
          cost += overlapX > 0 || overlapY > 0 ? 4 : 1;
      }
    }
  }
  return cost;
}

// Ищем ломаную по свободным горизонтальным и вертикальным коридорам вокруг карточек.
export function route(
  start: Point,
  end: Point,
  boxes: Point[],
  previous: Point[][],
) {
  const gap = 12;
  const from = { x: start.x + gap, y: start.y },
    to = { x: end.x - gap, y: end.y };
  const blocked = (a: Point, b: Point) =>
    boxes.some(
      (p) =>
        Math.max(a.x, b.x) > p.x &&
        Math.min(a.x, b.x) < p.x + width &&
        Math.max(a.y, b.y) > p.y &&
        Math.min(a.y, b.y) < p.y + height,
    );
  if (to.x >= from.x) {
    if (start.y === end.y && !blocked(start, end)) return [start, end];
    let best: Point[] | undefined;
    let cost = Infinity;
    for (const fraction of [0.5, 0.33, 0.67, 0.17, 0.83, 0, 1]) {
      const middle = from.x + (to.x - from.x) * fraction;
      const bends = [
        start,
        { x: middle, y: start.y },
        { x: middle, y: end.y },
        end,
      ];
      if (bends.slice(1).some((p, i) => blocked(bends[i], p))) continue;
      const score = intersections(bends, previous);
      if (score < cost) {
        best = bends;
        cost = score;
      }
      if (score === 0) break;
    }
    if (best) return best;
  }
  const xs = [
    ...new Set([
      from.x,
      to.x,
      ...boxes.flatMap((p) => [p.x - gap, p.x + width + gap]),
    ]),
  ].sort((a, b) => a - b);
  const ys = [
    ...new Set([
      from.y,
      to.y,
      ...boxes.flatMap((p) => [p.y - gap, p.y + height + gap]),
    ]),
  ].sort((a, b) => a - b);
  const index = (p: Point) => ys.indexOf(p.y) * xs.length + xs.indexOf(p.x);
  const point = (i: number) => ({
    x: xs[i % xs.length],
    y: ys[Math.floor(i / xs.length)],
  });
  const first = index(from),
    last = index(to);
  const queue = [first],
    parent = new Map([[first, -1]]);
  for (let i = 0; i < queue.length && !parent.has(last); i++) {
    const current = queue[i],
      a = point(current);
    const neighbors = [
      current + 1,
      current - 1,
      current + xs.length,
      current - xs.length,
    ]
      .filter((n) => n >= 0 && n < xs.length * ys.length && !parent.has(n))
      .map((n) => ({ n, b: point(n) }))
      .sort(
        (u, v) =>
          Math.abs(u.b.x - to.x) +
          Math.abs(u.b.y - to.y) -
          Math.abs(v.b.x - to.x) -
          Math.abs(v.b.y - to.y),
      );
    for (const { n, b } of neighbors) {
      if (a.x !== b.x && a.y !== b.y) continue;
      if (blocked(a, b)) continue;
      parent.set(n, current);
      queue.push(n);
    }
  }
  const path: Point[] = [];
  if (parent.has(last))
    for (let n = last; n !== -1; n = parent.get(n) ?? -1) path.push(point(n));
  // shortcut: при наложении карточек свободного выхода может не быть, пересмотреть вместе с ограничениями перетаскивания.
  else path.push(to, { x: from.x, y: to.y }, from);
  const points = [start, ...path.reverse(), end];
  return points.filter((p, i) => {
    const a = points[i - 1],
      b = points[i + 1];
    return (
      !a ||
      !b ||
      !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y))
    );
  });
}
