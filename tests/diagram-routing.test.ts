import { expect, test } from 'vitest';
import { height, width } from '@/components/diagrams/positions';
import { routeRelations } from '@/components/diagrams/route';
import type { DiagramRelation, Point } from '@/server/domain/diagram-layout';

const edge: DiagramRelation = {
  source: 'a',
  target: 'b',
  relation: 'depends_on',
  purpose: 'Запрос',
};

test('dragging a neighbour across the source picks the facing sides and keeps clear lines straight', () => {
  const a = { x: 0, y: 0 };
  for (const b of [
    { x: 400, y: 10 },
    { x: -400, y: -10 },
    { x: 10, y: 220 },
    { x: -10, y: -220 },
  ]) {
    const [{ path, labelAt }] = routeRelations({ a, b }, [edge]);
    expect(path).toHaveLength(2);
    expect(labelAt).toBeDefined();
    if (Math.abs(b.x) > width) {
      expect(path[0].x).toBe(b.x > 0 ? width : 0);
      expect(path[1].x).toBe(b.x > 0 ? b.x : b.x + width);
      expect(path[0].y).toBe(path[1].y);
    } else {
      expect(path[0].y).toBe(b.y > 0 ? height : 0);
      expect(path[1].y).toBe(b.y > 0 ? b.y : b.y + height);
      expect(path[0].x).toBe(path[1].x);
    }
  }
});

test('opposite dependencies bypass the intervening card on distinct tracks', () => {
  const obstacle = { x: 340, y: 0 };
  const routes = routeRelations(
    { a: { x: 0, y: 0 }, b: { x: 680, y: 0 }, obstacle },
    [edge, { ...edge, source: 'b', target: 'a' }],
  );
  const segments = (p: Point[]) => p.slice(1).map((b, i) => [p[i], b]);
  for (const { path } of routes)
    for (const [a, b] of segments(path)) {
      expect(a.x === b.x || a.y === b.y).toBe(true);
      expect(
        Math.max(a.x, b.x) > obstacle.x &&
          Math.min(a.x, b.x) < obstacle.x + width &&
          Math.max(a.y, b.y) > 0 &&
          Math.min(a.y, b.y) < height,
      ).toBe(false);
    }
  for (const [a, b] of segments(routes[0].path))
    for (const [c, d] of segments(routes[1].path)) {
      const overlap = (a: number, b: number, c: number, d: number) =>
        Math.min(Math.max(a, b), Math.max(c, d)) -
        Math.max(Math.min(a, b), Math.min(c, d));
      const x = overlap(a.x, b.x, c.x, d.x),
        y = overlap(a.y, b.y, c.y, d.y);
      expect((x > 0 && y === 0) || (y > 0 && x === 0)).toBe(false);
    }
});
