import { type Box, simplify } from '@/components/diagrams/orthogonal-path';
import type { Point } from '@/server/domain/diagram-layout';

const gap = 4;
export type Ports = { start: Point; end: Point; from: Point; to: Point };

type Step = { index: number; score: number };
function push(heap: Step[], step: Step) {
  let i = heap.length;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent].score <= step.score) break;
    heap[i] = heap[parent];
    i = parent;
  }
  heap[i] = step;
}
function pop(heap: Step[]) {
  const first = heap[0];
  const last = heap.pop();
  if (last && heap.length) {
    let i = 0;
    while (2 * i + 1 < heap.length) {
      let child = 2 * i + 1;
      if (heap[child + 1]?.score < heap[child].score) child++;
      if (last.score <= heap[child].score) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
  }
  return first.index;
}

// Один индекс на всю схему. В сетке есть выходы из карточек и коридоры
// у границ препятствий. Размер в пикселях не влияет на объём памяти.
export function createRouter(boxes: Box[], ports: Ports[]) {
  const coords = (axis: 'x' | 'y', size: 'width' | 'height') =>
    Array.from(
      new Set([
        ...boxes.flatMap((b) => [
          b[axis] - gap,
          // Без внутренней точки шаг по пустой оси может перепрыгнуть узкое препятствие.
          b[axis] + b[size] / 2,
          b[axis] + b[size] + gap,
        ]),
        ...ports.flatMap((p) => [p.from[axis], p.to[axis]]),
      ]),
    ).sort((a, b) => a - b);
  const xs = coords('x', 'width'),
    ys = coords('y', 'height');
  const w = xs.length,
    size = w * ys.length;
  const index = (p: Point) => ys.indexOf(p.y) * w + xs.indexOf(p.x);
  const point = (i: number) => ({ x: xs[i % w], y: ys[Math.floor(i / w)] });
  // Ограничиваем память отдельного расчёта. При нехватке места оставляем
  // рабочие предварительные линии и показываем предупреждение.
  if (size > 24_000_000) throw new RangeError('ROUTING_GRID_TOO_LARGE');
  const blocked = new Uint8Array(size);
  for (const box of boxes) {
    const left = xs.indexOf(box.x - gap) + 1,
      right = xs.indexOf(box.x + box.width + gap);
    const top = ys.indexOf(box.y - gap) + 1,
      bottom = ys.indexOf(box.y + box.height + gap);
    for (let y = top; y < bottom; y++)
      blocked.fill(1, y * w + left, y * w + right);
  }
  const parent = new Int8Array(size);
  const seen = new Uint16Array(size);
  const used = new Uint8Array(size);
  const delta = [0, 1, -1, w, -w];
  let version = 0;
  return function search({ start, end, from, to }: Ports) {
    const first = index(from),
      last = index(to);
    if (blocked[first] || blocked[last]) return null;
    const heap = [{ index: first, score: 0 }];
    if (++version > 65535) {
      seen.fill(0);
      version = 1;
    }
    seen[first] = version;
    parent[first] = 0;
    function visit(i: number, prev: number, dir: number) {
      if (blocked[i] || seen[i] === version) return;
      seen[i] = version;
      parent[i] = dir;
      const turn = prev !== first && parent[prev] !== dir;
      const distance =
        Math.abs(xs[i % w] - to.x) + Math.abs(ys[Math.floor(i / w)] - to.y);
      push(heap, {
        index: i,
        score:
          distance + (turn ? 32 : 0) + (used[i] & (dir <= 2 ? 1 : 2) ? 48 : 0),
      });
    }
    // Поиск в сторону цели. При тупике очередь сохраняет альтернативные обходы.
    while (heap.length && seen[last] !== version) {
      const i = pop(heap);
      if (i % w > 0) visit(i - 1, i, 1);
      if (i % w < w - 1) visit(i + 1, i, 2);
      if (i >= w) visit(i - w, i, 3);
      if (i + w < size) visit(i + w, i, 4);
    }
    if (seen[last] !== version) return null;
    const path = [end];
    for (let i = last; i !== first; i += delta[parent[i]]) {
      path.push(point(i));
      used[i] |= parent[i] <= 2 ? 1 : 2;
    }
    path.push(from, start);
    return simplify(path.reverse());
  };
}
