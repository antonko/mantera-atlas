import { expect, test } from 'vitest';
import {
  arrangeService,
  automaticLayout,
} from '@/components/diagrams/automatic-layout';
import { serviceFrames } from '@/components/diagrams/frames';
import { lineQuality } from '@/components/diagrams/layout-quality';
import { gap, segmentBlocked } from '@/components/diagrams/orthogonal-path';
import {
  frameBounds,
  height,
  initialLayout,
  width,
} from '@/components/diagrams/positions';
import { diagramGeometry } from '@/components/diagrams/route';
import type {
  DiagramObject,
  DiagramRelation,
} from '@/server/domain/diagram-layout';

function card(
  id: string,
  kind: DiagramObject['kind'] = 'Service',
  host?: string,
): DiagramObject {
  return {
    id,
    name: id,
    slug: id,
    kind,
    member: kind === 'Service',
    product_name: null,
    service_kind: null,
    web_exposure: null,
    data_kind: null,
    links: [],
    placements: host
      ? [{ id: host, name: host, kind: 'host', runtime: null }]
      : [],
  };
}

function relations(
  nodes: DiagramObject[],
  pairs: number[][],
): DiagramRelation[] {
  return pairs.map(([a, b]) => ({
    source: nodes[a].id,
    target: nodes[b].id,
    relation:
      nodes[b].kind === 'Service'
        ? 'depends_on'
        : nodes[b].kind === 'DataResource'
          ? 'uses'
          : 'integrates_with',
  }));
}

// У общих хранилищ одинаковые потребители, но меняется порядок связей при маршрутизации.
test.each([
  {
    limit: 5,
    pairs: [
      [6, 5],
      [7, 2],
      [7, 1],
      [7, 5],
      [7, 0],
      [5, 1],
      [5, 4],
      [5, 3],
      [5, 0],
      [8, 1],
      [8, 7],
      [8, 0],
    ],
  },
  {
    limit: 9,
    pairs: [
      [8, 0],
      [8, 1],
      [8, 7],
      [5, 3],
      [5, 4],
      [5, 0],
      [5, 1],
      [7, 2],
      [7, 5],
      [7, 0],
      [7, 1],
      [6, 5],
    ],
  },
])(
  'shared storage stays outside the product with at most $limit crossings',
  async ({ limit, pairs }) => {
    const nodes = [
      card('db', 'DataResource'),
      card('cache', 'DataResource'),
      card('queue', 'DataResource'),
      card('crm', 'ExternalSystem'),
      { ...card('foreign'), member: false },
      card('api'),
      card('web'),
      card('worker'),
      card('sync'),
    ];
    const edges = relations(nodes, pairs);
    const graph = { nodes, edges };
    const positions = await automaticLayout(graph);
    expect(await automaticLayout(graph)).toEqual(positions);
    const members = nodes.filter((n) => n.member).map((n) => n.id);
    const {
      frames: [box],
      routes,
    } = diagramGeometry(positions, edges, [
      { key: 'product', label: '', members },
    ]);
    const quality = lineQuality(routes.map((r) => r.path));
    expect(quality.crossings).toBeLessThanOrEqual(limit);
    expect(quality.shared).toBe(0);
    for (const n of nodes.filter((n) => !n.member)) {
      const p = positions[n.id];
      expect(
        p.x >= box.x + box.width ||
          p.y >= box.y + box.height ||
          p.x + width <= box.x ||
          p.y + height <= box.y,
      ).toBe(true);
    }
    const viewport = { x: 1, y: 2, zoom: 0.7 };
    const saved = { api: { x: 800, y: 20 } };
    const restored = await initialLayout(
      { ...graph, layout: { positions: saved, viewport } },
      automaticLayout,
    );
    expect(restored.initial.api).toEqual(saved.api);
    expect(restored.viewport).toEqual(viewport);
    expect(restored.automatic).toEqual(positions);
  },
);

test('a resource on the same host leaves separate paths to remote resources', () => {
  const nodes = [
    card('local', 'DataResource', 'a'),
    card('db', 'DataResource', 'b'),
    card('queue', 'DataResource', 'c'),
    card('other', 'Service', 'd'),
    { ...card('api', 'Service', 'a'), center: true },
  ];
  const edges = relations(nodes, [
    [4, 3],
    [4, 2],
    [4, 0],
    [4, 1],
  ]);
  const positions = arrangeService({ nodes, edges });
  const local = positions.local;
  const clearance = {
    x: local.x - gap,
    y: local.y - gap,
    width: width + 2 * gap,
    height: height + 2 * gap,
  };
  const { routes } = diagramGeometry(positions, edges, serviceFrames(nodes));
  for (const { relation, path } of routes) {
    if (relation.target === 'local') continue;
    expect(
      path.some((p, i) => i > 0 && segmentBlocked(path[i - 1], p, [clearance])),
    ).toBe(false);
  }
  expect(lineQuality(routes.map((r) => r.path))).toMatchObject({
    crossings: 0,
    overlap: 0,
  });
});

test('a mixed group can move to the left without splitting its host', () => {
  const nodes = [
    card('db', 'DataResource', 'a'),
    card('queue', 'DataResource', 'b'),
    card('cache', 'DataResource', 'c'),
    card('other', 'Service', 'd'),
    { ...card('api', 'Service', 'e'), center: true },
    card('caller', 'Service', 'a'),
  ];
  const edges = relations(nodes, [
    [4, 3],
    [5, 4],
    [4, 2],
    [4, 1],
    [4, 0],
  ]);
  const positions = arrangeService({ nodes, edges });
  const { routes } = diagramGeometry(positions, edges, serviceFrames(nodes));
  const box = frameBounds(Object.values(positions));
  expect(box.width).toBeGreaterThan(box.height);
  expect(positions.caller.x).toBeLessThan(positions.api.x);
  expect(positions.db.x).toBe(positions.caller.x);
  const q = lineQuality(routes.map((r) => r.path));
  expect(q.crossings).toBe(0);
  expect(q.bends).toBeLessThanOrEqual(6);
});

test('a remote group can leave a crowded column for the vertical axis', () => {
  const nodes = [
    card('db', 'DataResource', 'a'),
    card('queue', 'DataResource', 'b'),
    card('crm', 'ExternalSystem'),
    card('other', 'Service', 'c'),
    { ...card('api', 'Service', 'd'), center: true },
    card('caller', 'Service', 'e'),
    card('web', 'Service', 'f'),
    card('sync', 'Service', 'g'),
  ];
  const edges = relations(nodes, [
    [4, 3],
    [5, 4],
    [6, 4],
    [7, 4],
    [4, 2],
    [4, 0],
    [4, 1],
  ]);
  const positions = arrangeService({ nodes, edges });
  expect(positions.crm.x).toBe(positions.api.x);
  expect(Math.abs(positions.crm.y - positions.api.y)).toBeGreaterThan(height);
  const { routes } = diagramGeometry(positions, edges, serviceFrames(nodes));
  expect(lineQuality(routes.map((r) => r.path))).toMatchObject({
    crossings: 0,
    overlap: 0,
  });
});

test('touching a bend does not count as a crossing or a common path', () => {
  const horizontal = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
  ];
  const touch = [
    { x: 60, y: -40 },
    { x: 60, y: 0 },
  ];
  const cross = [
    { x: 60, y: -40 },
    { x: 60, y: 40 },
  ];
  const common = [
    { x: 60, y: 0 },
    { x: 100, y: 0 },
  ];
  expect(lineQuality([horizontal, touch])).toMatchObject({
    crossings: 0,
    overlap: 0,
  });
  expect(lineQuality([horizontal, cross])).toMatchObject({
    crossings: 1,
    overlap: 0,
  });
  expect(lineQuality([horizontal, common])).toMatchObject({
    crossings: 0,
    shared: 1,
    overlap: 40,
  });
});
