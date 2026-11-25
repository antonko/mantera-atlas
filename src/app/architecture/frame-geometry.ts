import type { Placement } from '@/server/domain/architecture';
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

// Координаты хранятся относительно постоянного начала рамки. Её видимая
// граница может уходить влево и вверх, не сдвигая соседние блоки.
export function fitFrames(
  items: LayoutItem[],
  positions: Record<string, Point>,
) {
  const bounds = new Map(
    items.map((item) => [
      item.id,
      { left: 0, top: 0, right: item.width, bottom: item.height },
    ]),
  );
  // Родитель в раскладке всегда идёт раньше детей.
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const parent = item.parentId && bounds.get(item.parentId);
    if (!parent) continue;
    const box = bounds.get(item.id);
    if (!box) continue;
    const { x, y } = positions[item.id] ?? item.position;
    parent.left = Math.min(parent.left, x + box.left - inset);
    parent.top = Math.min(parent.top, y + box.top - header);
    parent.right = Math.max(parent.right, x + box.right + inset);
    parent.bottom = Math.max(parent.bottom, y + box.bottom + inset);
  }
  return items.map((item) => {
    const box = bounds.get(item.id);
    if (!box) throw new Error('Не найдены границы блока');
    const parent = item.parentId ? bounds.get(item.parentId) : undefined;
    const { x, y } = positions[item.id] ?? item.position;
    return {
      position: {
        x: x + box.left - (parent?.left ?? 0),
        y: y + box.top - (parent?.top ?? 0),
      },
      width: box.right - box.left,
      height: box.bottom - box.top,
    };
  });
}
