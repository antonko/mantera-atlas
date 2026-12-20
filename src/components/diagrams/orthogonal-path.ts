import type { Point } from '@/server/domain/diagram-layout';

export type Box = Point & { width: number; height: number };
export const gap = 12;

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
          cost += overlapX > 0 || overlapY > 0 ? 1000 + overlapX + overlapY : 1;
      }
    }
  }
  return cost;
}

// Убираем промежуточные точки только после проверки, что маршрут не разворачивается внутрь карточки.
export function simplify(points: Point[]) {
  const unique = points.filter(
    (p, i) => !i || p.x !== points[i - 1].x || p.y !== points[i - 1].y,
  );
  return unique.filter((p, i) => {
    const a = unique[i - 1],
      b = unique[i + 1];
    return (
      !a ||
      !b ||
      !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y))
    );
  });
}

export function segmentBlocked(a: Point, b: Point, boxes: Box[]) {
  return boxes.some(
    (p) =>
      Math.max(a.x, b.x) > p.x &&
      Math.min(a.x, b.x) < p.x + p.width &&
      Math.max(a.y, b.y) > p.y &&
      Math.min(a.y, b.y) < p.y + p.height,
  );
}

export function route(
  start: Point,
  end: Point,
  from: Point,
  to: Point,
  boxes: Box[],
  previous: Point[][],
) {
  const blocked = (a: Point, b: Point) => segmentBlocked(a, b, boxes);
  let best: Point[] | undefined;
  let bestScore = Infinity;
  function consider(turns: Point[]) {
    const raw = [start, from, ...turns, to, end];
    if (raw.some((p, i) => i > 0 && blocked(raw[i - 1], p))) return;
    const points = simplify(raw);
    const length = points.reduce(
      (sum, p, i) =>
        i
          ? sum +
            Math.abs(p.x - points[i - 1].x) +
            Math.abs(p.y - points[i - 1].y)
          : sum,
      0,
    );
    const crossings = intersections(points, previous);
    const score = length + 18 * points.length + 36 * crossings;
    if (score < bestScore) {
      bestScore = score;
      best = points;
    }
    return points.length === 2 && !crossings;
  }
  if ((from.x === to.x || from.y === to.y) && consider([]) && best) return best;
  const viaX = (x: number) =>
    consider([
      { x, y: from.y },
      { x, y: to.y },
    ]);
  const viaY = (y: number) =>
    consider([
      { x: from.x, y },
      { x: to.x, y },
    ]);
  for (const fraction of [0.5, 0.25, 0.75, 0, 1]) {
    viaX(from.x + (to.x - from.x) * fraction);
    viaY(from.y + (to.y - from.y) * fraction);
  }
  if (!best || intersections(best, previous) >= 1000) {
    for (const box of boxes) {
      viaX(box.x - gap);
      viaX(box.x + box.width + gap);
      viaY(box.y - gap);
      viaY(box.y + box.height + gap);
    }
  }
  if (best) return best;
  // Несколько препятствий подряд могут потребовать больше двух поворотов.
  const xs = [
    ...new Set([
      from.x,
      to.x,
      ...boxes.flatMap((p) => [p.x - gap, p.x + p.width + gap]),
    ]),
  ].sort((a, b) => a - b);
  const ys = [
    ...new Set([
      from.y,
      to.y,
      ...boxes.flatMap((p) => [p.y - gap, p.y + p.height + gap]),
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
  return simplify([start, ...path.reverse(), end]);
}
