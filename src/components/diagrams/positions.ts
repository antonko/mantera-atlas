import type { DiagramObject, Point } from '@/server/domain/product-diagram';
export const width = 240;
export const height = 108;
export function restorePositions(
  nodes: DiagramObject[],
  automatic: Record<string, Point>,
  saved: Record<string, Point> = {},
) {
  const positions: Record<string, Point> = {};
  for (const { id } of nodes) if (saved[id]) positions[id] = saved[id];
  for (const { id } of nodes) {
    if (positions[id]) continue;
    const candidate = { ...automatic[id] };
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
