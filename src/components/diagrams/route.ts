import type { Point } from '@/server/domain/product-diagram';
import { height, width } from './positions';

// Ищем ломаную по свободным горизонтальным и вертикальным коридорам вокруг карточек.
export function route(source: Point, target: Point, boxes: Point[], lane = 0) {
  const gap = 16 + lane * 5;
  const start = { x: source.x + width, y: source.y + height / 2 };
  const end = { x: target.x, y: target.y + height / 2 };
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
  const svg = (points: Point[]) =>
    points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
  if (to.x >= from.x) {
    const middle = from.x + ((to.x - from.x) * (lane + 1)) / 5;
    const bends = [
      start,
      { x: middle, y: start.y },
      { x: middle, y: end.y },
      end,
    ];
    if (bends.slice(1).every((p, i) => !blocked(bends[i], p)))
      return svg(bends);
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
  else path.push(to, { x: from.x, y: to.y }, from);
  return svg([start, ...path.reverse(), end]);
}
