import ELK, { type ElkNode } from 'elkjs/lib/elk.bundled.js';
import type {
  Placement,
  projectArchitecture,
} from '@/server/domain/architecture';

type Box = { x: number; y: number; width: number; height: number };
export type LayoutItem = Omit<Placement, 'children'> &
  Box & { children: LayoutItem[] };
function size(node: ElkNode) {
  if (node.width === undefined || node.height === undefined)
    throw new Error('Не удалось определить размер элемента схемы');
  return { width: node.width, height: node.height };
}
export async function layoutGraph(
  graph: ReturnType<typeof projectArchitecture>,
) {
  const all = new Map<string, Placement>();
  function shape(item: Placement): ElkNode {
    all.set(item.id, item);
    if (item.children.length)
      return {
        id: item.id,
        children: item.children.map(shape),
        layoutOptions: { 'elk.padding': '[top=66,left=24,bottom=24,right=24]' },
      };
    return {
      id: item.id,
      width: 224,
      height: item.hosts ? Math.min(item.hosts.length, 3) * 27 + 46 : 62,
    };
  }
  const root = await new ELK().layout<ElkNode>({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.direction': 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '32',
      'elk.layered.spacing.nodeNodeBetweenLayers': '56',
    },
    children: graph.sites.map(shape),
    edges: graph.uses.map(({ source, target }, i) => ({
      id: String(i),
      sources: [source],
      targets: [target],
    })),
  });
  const origins = new Map([['root', { x: 0, y: 0 }]]);
  let start: { x: number; y: number } | undefined;
  let firstService: { x: number; y: number } | undefined;
  function box(node: ElkNode, parent: { x: number; y: number }): LayoutItem {
    const x = node.x ?? 0,
      y = node.y ?? 0;
    const origin = { x: parent.x + x, y: parent.y + y };
    origins.set(node.id, origin);
    const item = all.get(node.id);
    if (!item) throw new Error('Неизвестный элемент раскладки');
    const center = {
      x: origin.x + size(node).width / 2,
      y: origin.y + size(node).height / 2,
    };
    if (item.object?.kind === 'Service') firstService ??= center;
    if (
      item.object?.kind === 'KubernetesCluster' &&
      item.children.some((child) => child.object?.kind === 'Service')
    )
      start ??= center;
    return {
      ...item,
      x,
      y,
      ...size(node),
      children: (node.children ?? []).map((n) => box(n, origin)),
    };
  }
  const sites = (root.children ?? []).map((n) => box(n, { x: 0, y: 0 }));
  const lines = (root.edges ?? []).flatMap((edge) => {
    const origin = origins.get(edge.container ?? 'root');
    if (!origin) throw new Error('Неизвестная рамка связи');
    return (edge.sections ?? []).map((section) => ({
      id: section.id,
      source: edge.sources[0],
      target: edge.targets[0],
      path: [
        section.startPoint,
        ...(section.bendPoints ?? []),
        section.endPoint,
      ]
        .map(
          (p, i) => `${(i ? 'L' : 'M') + (origin.x + p.x)} ${origin.y + p.y}`,
        )
        .join(' '),
    }));
  });
  return {
    sites,
    lines,
    start: start ??
      firstService ?? {
        x: sites[0].x + sites[0].width / 2,
        y: sites[0].y + 45,
      },
    ...size(root),
  };
}
export type ArchitectureLayout = Awaited<ReturnType<typeof layoutGraph>>;
