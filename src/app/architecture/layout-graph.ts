import { height, width } from '@/components/diagrams/positions';
import type {
  Placement,
  projectArchitecture,
} from '@/server/domain/architecture';
import type { Point } from '@/server/domain/diagram-layout';
export const blockWidth = 224;
export const blockHeight = 64;
export const inset = 20;
export const header = 64;
export type LayoutItem = Omit<Placement, 'children'> & {
  position: Point;
  width: number;
  height: number;
  parentId?: string;
};
export function layoutGraph(graph: ReturnType<typeof projectArchitecture>) {
  const nodes: LayoutItem[] = [];
  let startId: string | undefined;
  function arrange(item: Placement, parentId?: string): LayoutItem {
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
    if (
      item.object?.kind === 'KubernetesCluster' &&
      item.children.some((c) => c.object?.kind === 'Service')
    )
      startId ??= item.id;
    const children = item.children.map((child) => arrange(child, item.id));
    if (children.length) {
      // Узлы с нагрузкой идут первыми. Свободные серверы занимают компактную сетку.
      const idle = children.filter(
        (c) => c.object?.kind === 'Host' && c.height === blockHeight,
      );
      const idleIds = new Set(idle.map((n) => n.id));
      let y = header + inset;
      for (const row of [children.filter((c) => !idleIds.has(c.id)), idle]) {
        if (!row.length) continue;
        const cols = Math.ceil(Math.sqrt(row.length));
        const bounds = pack(row, cols, y);
        node.width = Math.max(node.width, bounds.width + inset + 80);
        y = bounds.bottom + inset * 2;
      }
      node.height = y + inset;
    }
    return node;
  }
  function pack(items: LayoutItem[], columns: number, top: number) {
    let bottom = top,
      width = 0;
    for (let i = 0; i < items.length; i += columns) {
      let x = inset;
      const row = items.slice(i, i + columns);
      for (const child of row) {
        child.position = { x, y: bottom };
        x += child.width + 2 * inset;
      }
      width = Math.max(width, x - inset);
      bottom += Math.max(...row.map((n) => n.height)) + 2 * inset;
    }
    return { width, bottom: bottom - 2 * inset };
  }
  const sites = graph.sites.map((s) => arrange(s));
  pack(sites, Math.max(1, Math.ceil(Math.sqrt(sites.length))), inset);
  return {
    nodes,
    lines: graph.uses,
    startId:
      startId ??
      nodes.find((n) => n.object?.kind === 'Service')?.id ??
      sites[0]?.id,
  };
}
export type ArchitectureLayout = ReturnType<typeof layoutGraph>;
