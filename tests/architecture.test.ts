import { expect, it } from 'vitest';
import { layoutGraph } from '@/app/architecture/layout-graph';
import {
  type ArchitectureNode,
  projectArchitecture,
} from '@/server/domain/architecture';

const node = (
  kind: ArchitectureNode['kind'],
  id: string,
): ArchitectureNode => ({ kind, id, name: id, slug: id });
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
      { source: 's', target: 'r', relation: 'uses' },
    ],
  });
  expect(graph.sites[0].children.map((n) => n.id)).toEqual([
    '/site/k',
    '/site/r',
    '/site/idle',
  ]);
  expect(graph.sites[0].children[2].hosts?.[0].id).toBe('idle');
  expect(graph.uses).toEqual([
    { source: '/site/k/s', target: '/site/r' },
    { source: 'unplaced/h/s', target: '/site/r' },
  ]);
  const layout = await layoutGraph(graph);
  expect(layout.lines).toHaveLength(2);
  expect(
    layout.lines.every(
      (l) => l.path.startsWith('M') && !l.path.includes('NaN'),
    ),
  ).toBe(true);
  const site = layout.sites[0];
  for (const c of site.children) {
    expect(c.y).toBeGreaterThanOrEqual(60);
    expect(c.x + c.width).toBeLessThanOrEqual(site.width);
  }
});
it('сохраняет пустые площадки и пустой каталог', () => {
  expect(projectArchitecture({ nodes: [], edges: [] })).toEqual({
    sites: [],
    uses: [],
  });
  expect(
    projectArchitecture({ nodes: [node('Hosting', 'empty')], edges: [] })
      .sites[0].children,
  ).toEqual([]);
});
