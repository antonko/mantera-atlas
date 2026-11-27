import { expect, it } from 'vitest';
import { fitFrames } from '@/app/architecture/frame-geometry';
import { layoutGraph } from '@/app/architecture/layout-graph';
import { getArchitecture } from '@/server/db/architecture';
import { createPool } from '@/server/db/client';
import { applyMigrations } from '@/server/db/migrate';
import {
  type ArchitectureNode,
  type ArchitectureSnapshot,
  projectArchitecture,
} from '@/server/domain/architecture';
import { saveArchitectureLayout } from '@/server/domain/architecture-layout';
import { createEntity } from '@/server/domain/catalog';
import { createHosting } from '@/server/domain/hostings';
import { clearCatalog, testEditor } from './catalog-fixtures';

const node = (
  kind: ArchitectureNode['kind'],
  id: string,
): ArchitectureNode => ({
  kind,
  id,
  name: id,
  slug: id,
  links: [],
  service_kind: null,
  data_kind: null,
  web_exposure: null,
});
it('сохраняет размещения и ведёт стрелки от каждой копии сервиса к ресурсу', async () => {
  const graph = projectArchitecture({
    nodes: [
      node('Hosting', 'site'),
      node('KubernetesCluster', 'k'),
      node('Host', 'h'),
      node('Host', 'idle'),
      node('Service', 's'),
      node('DataResource', 'r'),
    ],
    edges: [
      { source: 'k', target: 'site', relation: 'hosted_in' },
      { source: 'h', target: 'gone', relation: 'hosted_in' },
      { source: 'idle', target: 'site', relation: 'hosted_in' },
      { source: 's', target: 'k', relation: 'runs_on' },
      { source: 's', target: 'h', relation: 'runs_on' },
      { source: 'r', target: 'site', relation: 'hosted_in' },
      {
        source: 's',
        target: 'r',
        relation: 'uses',
        purpose: 'Хранение заказов',
      },
    ],
  });
  expect(graph.sites[0].children.map((n) => n.id)).toEqual([
    '/site/k',
    '/site/idle',
    '/site/r',
  ]);
  expect(graph.sites[0].children[1].object?.id).toBe('idle');
  expect(graph.relations).toEqual([
    {
      source: '/site/k/s',
      target: '/site/r',
      relation: 'uses',
      purpose: 'Хранение заказов',
    },
    {
      source: 'unplaced/h/s',
      target: '/site/r',
      relation: 'uses',
      purpose: 'Хранение заказов',
    },
  ]);
  const layout = await layoutGraph(graph);
  expect(layout.lines).toEqual(graph.relations);
  const cluster = layout.nodes.find((n) => n.id === '/site/k');
  const resource = layout.nodes.find((n) => n.id === '/site/r');
  expect(resource?.position.x).toBeGreaterThan(
    (cluster?.position.x ?? 0) + (cluster?.width ?? 0),
  );
  const site = layout.nodes.find((n) => n.id === '/site');
  expect(site).toBeDefined();
  for (const n of layout.nodes.filter((n) => n.parentId === '/site')) {
    expect(n.position.y).toBeGreaterThanOrEqual(60);
    expect(n.position.x + n.width).toBeLessThanOrEqual(site?.width ?? 0);
  }
});
it('сохраняет пустые площадки и пустой каталог', () => {
  expect(projectArchitecture({ nodes: [], edges: [] })).toEqual({
    sites: [],
    relations: [],
  });
  expect(
    projectArchitecture({ nodes: [node('Hosting', 'empty')], edges: [] })
      .sites[0].children,
  ).toEqual([]);
});

it('сохраняет общую раскладку и отклоняет параллельную запись старой версии', async () => {
  const pool = createPool('TEST_DATABASE_URL');
  try {
    await applyMigrations(pool);
    await clearCatalog(pool);
    const service = await createEntity(
      pool,
      'Service',
      { name: 'Service' },
      { origin: 'import' },
    );
    const layout = {
      positions: {
        [`unplaced/${service.id}`]: { x: 50, y: 80 },
        unplaced: { x: 4, y: 8 },
      },
      viewport: { x: 5, y: 6, zoom: 1 },
    };
    const author = await testEditor(pool);
    const results = await Promise.allSettled([
      saveArchitectureLayout(pool, 0, layout, author),
      saveArchitectureLayout(pool, 0, layout, author),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { status: 409 },
    });
    expect(await getArchitecture(pool)).toMatchObject({ revision: 1, layout });
    expect(
      (
        await pool.query(
          'SELECT count(*)::int AS n FROM audit_events WHERE diagram_id IS NOT NULL',
        )
      ).rows[0].n,
    ).toBe(1);
  } finally {
    await pool.end();
  }
});

it('расширяет сервер и площадку по четырём сторонам, сохраняя абсолютную позицию соседей', async () => {
  const nodes = [
    node('Hosting', 'p'),
    node('Host', 'h'),
    node('Service', 's'),
    node('DataResource', 'r'),
  ];
  const { nodes: items } = await layoutGraph(
    projectArchitecture({
      nodes,
      edges: [
        { source: 'h', target: 'p', relation: 'hosted_in' },
        { source: 's', target: 'h', relation: 'runs_on' },
        { source: 'r', target: 'h', relation: 'runs_on' },
      ],
    }),
  );
  const positions = Object.fromEntries(items.map((n) => [n.id, n.position]));
  const [site, host, service, resource] = items;
  for (const offset of [-1200, 1200]) {
    const [p, h, s, r] = fitFrames(items, {
      ...positions,
      [service.id]: { x: offset, y: offset },
    });
    expect(h.width).toBeGreaterThan(host.width);
    expect(h.height).toBeGreaterThan(host.height);
    expect(p.width).toBeGreaterThan(site.width);
    expect(p.height).toBeGreaterThan(site.height);
    for (const axis of ['x', 'y'] as const) {
      expect(p.position[axis] + h.position[axis] + r.position[axis]).toBe(
        site.position[axis] + host.position[axis] + resource.position[axis],
      );
      expect(p.position[axis] + h.position[axis] + s.position[axis]).toBe(
        site.position[axis] + host.position[axis] + offset,
      );
    }
  }
});

it('размещает площадки и серверы с нагрузкой компактными рядами', async () => {
  const snapshot: ArchitectureSnapshot = { nodes: [], edges: [] };
  for (let site = 0; site < 4; site++) {
    const id = `site-${site}`;
    snapshot.nodes.push(node('Hosting', id));
    for (let host = 0; host < 12; host++) {
      const server = `${id}-host-${host}`;
      const service = `${server}-service`;
      snapshot.nodes.push(node('Host', server), node('Service', service));
      snapshot.edges.push(
        { source: server, target: id, relation: 'hosted_in' },
        { source: service, target: server, relation: 'runs_on' },
      );
    }
  }
  const { nodes } = await layoutGraph(projectArchitecture(snapshot));
  const sites = nodes.filter((item) => !item.parentId);
  const siteRows = new Set(sites.map((item) => item.position.y));
  expect(siteRows.size).toBeGreaterThan(1);
  expect(siteRows.size).toBeLessThan(sites.length);
  for (const site of sites) {
    const servers = nodes.filter((item) => item.parentId === site.id);
    const rows = new Set(servers.map((item) => item.position.y));
    expect(rows.size).toBeGreaterThan(1);
    expect(rows.size).toBeLessThan(servers.length);
    expect(site.width).toBeGreaterThan(site.height);
    expect(site.width).toBeLessThan(3 * site.height);
  }
});

it('показывает зависимость сайта от CMS между площадками', async () => {
  const pool = createPool('TEST_DATABASE_URL');
  const origin = { origin: 'import' } as const;
  try {
    await applyMigrations(pool);
    await clearCatalog(pool);
    const webSite = await createHosting(
      pool,
      { name: 'Веб-площадка', provider: 'test', hosting_kind: 'cloud-rental' },
      origin,
    );
    const cmsSite = await createHosting(
      pool,
      { name: 'Площадка CMS', provider: 'test', hosting_kind: 'cloud-rental' },
      origin,
    );
    const webHost = await createEntity(
      pool,
      'Host',
      { name: 'Веб-сервер', hosting_id: webSite.id },
      origin,
    );
    const cmsHost = await createEntity(
      pool,
      'Host',
      { name: 'Сервер CMS', hosting_id: cmsSite.id },
      origin,
    );
    const cms = await createEntity(
      pool,
      'Service',
      { name: 'Directus', hosts: [{ host_id: cmsHost.id }] },
      origin,
    );
    const website = await createEntity(
      pool,
      'Service',
      {
        name: 'Сайт',
        hosts: [{ host_id: webHost.id }],
        dependencies: [
          { depends_on_service_id: cms.id, purpose: 'Получение контента' },
        ],
      },
      origin,
    );
    const layout = await layoutGraph(await getArchitecture(pool));
    expect(layout.lines).toEqual([
      {
        relation: 'depends_on',
        purpose: 'Получение контента',
        source: `/${webSite.id}/${webHost.id}/${website.id}`,
        target: `/${cmsSite.id}/${cmsHost.id}/${cms.id}`,
      },
    ]);
    const sites = layout.nodes.filter((item) => !item.parentId);
    const source = sites.find((item) => item.object?.id === webSite.id);
    const target = sites.find((item) => item.object?.id === cmsSite.id);
    expect(target?.position.x).toBeGreaterThan(source?.position.x ?? Infinity);
  } finally {
    await pool.end();
  }
});
