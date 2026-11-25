import ELK, { type ElkNode } from 'elkjs/lib/elk.bundled.js';
import { height, width } from '@/components/diagrams/positions';
import type {
  Placement,
  projectArchitecture,
} from '@/server/domain/architecture';
import type { LayoutItem } from './frame-geometry';
import { blockHeight, blockWidth, header, inset } from './frame-geometry';

export async function layoutGraph(
  graph: ReturnType<typeof projectArchitecture>,
) {
  const nodes: LayoutItem[] = [];
  const items = new Map<string, LayoutItem>();
  const idleGroups = new Map<string, LayoutItem[]>();
  let startId: string | undefined;

  function build(item: Placement, parentId?: string): ElkNode {
    const card =
      item.object?.kind === 'Service' || item.object?.kind === 'DataResource';
    const node: LayoutItem = {
      id: item.id,
      object: item.object,
      parentId,
      position: { x: 0, y: 0 },
      width: card ? width : blockWidth,
      height: card ? height : blockHeight,
    };
    nodes.push(node);
    items.set(node.id, node);
    if (
      item.object?.kind === 'KubernetesCluster' &&
      item.children.some((child) => child.object?.kind === 'Service')
    )
      startId ??= item.id;
    const children: ElkNode[] = [];
    const idle: LayoutItem[] = [];
    const idleId = `idle:${item.id}`;
    for (const child of item.children) {
      const shape = build(child, item.id);
      if (child.object?.kind === 'Host' && !child.children.length) {
        const host = items.get(child.id);
        if (host) idle.push(host);
      } else {
        children.push(shape);
      }
    }
    // ELK размещает компактную сетку свободных серверов как единый блок.
    if (idle.length) {
      const columns = Math.ceil(Math.sqrt(idle.length));
      idleGroups.set(idleId, idle);
      idle.forEach((host, index) => {
        host.position = {
          x: (index % columns) * (blockWidth + inset),
          y: Math.floor(index / columns) * (blockHeight + inset),
        };
      });
      children.push({
        id: idleId,
        width: columns * (blockWidth + inset) - inset,
        height:
          Math.ceil(idle.length / columns) * (blockHeight + inset) - inset,
      });
    }
    return {
      id: node.id,
      width: node.width,
      height: node.height,
      ...(children.length && {
        children,
        layoutOptions: {
          'elk.padding': `[top=${header + inset},left=${inset},bottom=${inset},right=${inset}]`,
        },
      }),
    };
  }

  const sites = graph.sites.map((site) => build(site));
  if (sites.length) {
    const layout = await new ELK().layout({
      id: 'architecture',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
        'elk.direction': 'RIGHT',
        'elk.spacing.nodeNode': '40',
        'elk.layered.spacing.nodeNodeBetweenLayers': '88',
      },
      children: sites,
      edges: graph.uses.map(({ source, target }, index) => ({
        id: `uses:${index}`,
        sources: [source],
        targets: [target],
      })),
    });
    function read({ id, x = 0, y = 0, width, height, children }: ElkNode) {
      const node = items.get(id);
      if (node) {
        node.position = { x, y };
        node.width = Math.max(node.width, width ?? 0);
        node.height = Math.max(node.height, height ?? 0);
      }
      for (const host of idleGroups.get(id) ?? []) {
        host.position.x += x;
        host.position.y += y;
      }
      children?.forEach(read);
    }
    layout.children?.forEach(read);
  }

  return {
    nodes,
    lines: graph.uses,
    startId:
      startId ??
      nodes.find((n) => n.object?.kind === 'Service')?.id ??
      sites[0]?.id,
  };
}

export type ArchitectureLayout = Awaited<ReturnType<typeof layoutGraph>>;
