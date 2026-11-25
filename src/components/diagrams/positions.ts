import type { SnapGrid } from '@xyflow/react';
import type { DiagramLayout, Point } from '@/server/domain/diagram-layout';
export const diagramGrid: SnapGrid = [4, 4];

export function snapDiagramPoint({ x, y }: Point): Point {
  const [stepX, stepY] = diagramGrid;
  return {
    x: Math.round(x / stepX) * stepX,
    y: Math.round(y / stepY) * stepY,
  };
}

export const width = 240;
export const height = 108;
export const framePadding = { top: 56, side: 24, bottom: 24 };

export function frameBounds(points: Point[]) {
  const x = Math.min(...points.map((p) => p.x)) - framePadding.side;
  const y = Math.min(...points.map((p) => p.y)) - framePadding.top;
  return {
    x,
    y,
    width: Math.max(...points.map((p) => p.x)) + width + framePadding.side - x,
    height:
      Math.max(...points.map((p) => p.y)) + height + framePadding.bottom - y,
  };
}

export async function initialLayout<
  G extends { nodes: { id: string }[]; layout: DiagramLayout | null },
>(
  graph: G,
  arrange: (graph: G) => Record<string, Point> | Promise<Record<string, Point>>,
) {
  const saved = graph.layout?.positions;
  const automatic = graph.nodes.every((n) => saved?.[n.id])
    ? undefined
    : await arrange(graph);
  return {
    initial: saved
      ? restorePositions(graph.nodes, automatic ?? {}, saved)
      : (automatic ?? {}),
    automatic,
    viewport: graph.layout?.viewport,
  };
}

export function restorePositions(
  nodes: { id: string }[],
  automatic: Record<string, Point>,
  saved: Record<string, Point> = {},
) {
  const positions: Record<string, Point> = {};
  for (const { id } of nodes) if (saved[id]) positions[id] = saved[id];
  for (const { id } of nodes) {
    if (positions[id]) continue;
    const candidate = snapDiagramPoint(automatic[id]);
    while (
      Object.values(positions).some(
        (p) =>
          Math.abs(p.x - candidate.x) < width + 24 &&
          Math.abs(p.y - candidate.y) < height + 24,
      )
    )
      candidate.y += height + 36;
    positions[id] = candidate;
  }
  return positions;
}
