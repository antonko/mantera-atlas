import { expect, it } from 'vitest';
import { projectArchitecture } from '@/server/domain/architecture';

it('показывает сервис во всех размещениях и сохраняет узел без действующей площадки', () => {
  const kinds = [
    'Hosting',
    'Host',
    'KubernetesCluster',
    'Service',
    'Product',
    'DataResource',
    'ExternalSystem',
  ] as const;
  const nodes = kinds.map((kind) => ({
    id: kind,
    kind,
    name: kind,
    slug: kind,
  }));
  const map = projectArchitecture({
    nodes,
    edges: [
      { relation: 'hosted_in', source: 'Host', target: 'Hosting' },
      {
        relation: 'hosted_in',
        source: 'KubernetesCluster',
        target: 'archived',
      },
      { relation: 'runs_on', source: 'Service', target: 'Host' },
      { relation: 'runs_on', source: 'Service', target: 'KubernetesCluster' },
      { relation: 'part_of', source: 'Service', target: 'Product' },
      { relation: 'uses', source: 'Service', target: 'DataResource' },
      {
        relation: 'integrates_with',
        source: 'Service',
        target: 'ExternalSystem',
      },
    ],
  });
  expect(map.groups.map((g) => [g.site, g.members])).toEqual([
    ['Hosting', ['Host']],
    [null, ['KubernetesCluster']],
    [null, ['DataResource']],
    [null, ['ExternalSystem']],
  ]);
  expect(map.edges.filter((e) => e.source === 'Service')).toHaveLength(5);
  expect(map.edges.some((e) => e.target === 'archived')).toBe(false);
  expect(map.nodes.filter((n) => n.kind === 'Service')).toHaveLength(1);
});

it('оставляет пустую площадку в обзоре и исключает продукт без сервисов', () => {
  const site = {
    id: 'site',
    slug: 'site',
    name: 'Площадка',
    kind: 'Hosting',
  } as const;
  const product = {
    id: 'product',
    slug: 'product',
    name: 'Продукт',
    kind: 'Product',
  } as const;
  expect(projectArchitecture({ nodes: [site, product], edges: [] })).toEqual({
    nodes: [site],
    edges: [],
    groups: [],
  });
  expect(projectArchitecture({ nodes: [product], edges: [] })).toEqual({
    nodes: [],
    edges: [],
    groups: [],
  });
});
