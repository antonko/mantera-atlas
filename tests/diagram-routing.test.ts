import { expect, test } from 'vitest';
import { clipPath, intersects } from '@/app/architecture/lines';
import { createRouter } from '@/app/architecture/routing-grid';
import { height, width } from '@/components/diagrams/positions';
import { relationPorts, routeRelations } from '@/components/diagrams/route';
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

test('маршруты общей схемы огибают узкие заголовки и несколько последовательных преград', () => {
  const locations = { a: { x: 0, y: 0 }, b: { x: 1260, y: 0 } };
  const boxes = [
    { x: 0, y: 0, width, height },
    { x: 1260, y: 0, width, height },
    { x: 301, y: -600, width: 1, height: 710 },
    { x: 520, y: -40, width: 200, height: 600 },
    { x: 900, y: -500, width: 240, height: 700 },
  ];
  const ports = relationPorts(locations, [
    edge,
    { ...edge, source: 'b', target: 'a' },
  ]);
  const paths = ports.map(createRouter(boxes, ports));
  for (const [i, path] of paths.entries()) {
    expect(path?.[0]).toEqual(ports[i].start);
    expect(path?.at(-1)).toEqual(ports[i].end);
    if (!path) throw Error('Missing path');
    for (const box of boxes) expect(intersects(path, box)).toBe(false);
    for (let j = 1; j < path.length; j++)
      expect(path[j - 1].x === path[j].x || path[j - 1].y === path[j].y).toBe(
        true,
      );
  }
});

test('при перекрытом выходе маршрут не помечается как точный', () => {
  const ports = relationPorts({ a: { x: 0, y: 0 }, b: { x: 600, y: 0 } }, [
    edge,
  ]);
  expect(
    createRouter([{ x: 240, y: 0, width, height }], ports)(ports[0]),
  ).toBeNull();
});

test('линия видна даже когда её концы находятся за пределами экрана', () => {
  const view = { x: 100, y: 20, width: 200, height: 100 };
  expect(
    intersects(
      [
        { x: -100, y: 60 },
        { x: 500, y: 60 },
      ],
      view,
    ),
  ).toBe(true);
  expect(
    intersects(
      [
        { x: -100, y: 60 },
        { x: -100, y: 300 },
        { x: 500, y: 300 },
      ],
      view,
    ),
  ).toBe(false);
});

test('обрезка не соединяет разрывы и не ставит стрелку на границе экрана', () => {
  const box = { x: 0, y: 0, width: 100, height: 100 };
  const path = [
    { x: -50, y: 10 },
    { x: 200, y: 10 },
    { x: 200, y: 30 },
    { x: 75, y: 30 },
  ];
  expect(clipPath(path.slice(0, 2), box)).toEqual({
    d: 'M0 10L100 10',
    arrow: false,
  });
  expect(clipPath(path, box)).toEqual({
    d: 'M0 10L100 10M100 30L75 30',
    arrow: true,
  });
});
