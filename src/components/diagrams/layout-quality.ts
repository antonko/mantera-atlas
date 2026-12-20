import type { DiagramRelation, Point } from '@/server/domain/diagram-layout';
import type { DiagramFrame } from './frames';
import { type Box, segmentBlocked } from './orthogonal-path';
import { height, width } from './positions';
import { diagramGeometry } from './route';

type Positions = Record<string, Point>;

function segments(path: Point[]) {
  return path.slice(1).map((b, i) => {
    const a = path[i];
    const horizontal = a.y === b.y;
    const start = horizontal ? a.x : a.y,
      end = horizontal ? b.x : b.y;
    return {
      horizontal,
      axis: horizontal ? a.y : a.x,
      low: Math.min(start, end),
      high: Math.max(start, end),
    };
  });
}

// В отличие от штрафа маршрутизатора, касание в точке не считаем пересечением.
export function lineQuality(paths: Point[][]) {
  let shared = 0,
    crossings = 0,
    overlap = 0,
    bends = 0,
    length = 0;
  const conflicts = new Set<number>();
  const lines = paths.map(segments);
  for (const [i, line] of lines.entries()) {
    bends += line.length - 1;
    for (const s of line) length += s.high - s.low;
    for (let j = 0; j < i; j++) {
      let common = 0;
      for (const a of line)
        for (const b of lines[j]) {
          if (a.horizontal === b.horizontal) {
            if (a.axis === b.axis)
              common += Math.max(
                0,
                Math.min(a.high, b.high) - Math.max(a.low, b.low),
              );
          } else if (
            a.low < b.axis &&
            b.axis < a.high &&
            b.low < a.axis &&
            a.axis < b.high
          ) {
            crossings++;
            conflicts.add(i).add(j);
          }
        }
      if (common > 0) conflicts.add(i).add(j);
      if (common >= 40) shared++;
      overlap += common;
    }
  }
  return { shared, crossings, overlap, bends, length, conflicts };
}

function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function evaluate(
  positions: Positions,
  edges: DiagramRelation[],
  frames: DiagramFrame[],
) {
  const {
    routes,
    headers,
    frames: bounds,
  } = diagramGeometry(positions, edges, frames);
  const cards = Object.entries(positions).map(([id, p]) => ({
    id,
    ...p,
    width,
    height,
  }));
  const boxes = [...cards, ...bounds];
  const w =
    Math.max(...boxes.map((b) => b.x + b.width)) -
    Math.min(...boxes.map((b) => b.x));
  const h =
    Math.max(...boxes.map((b) => b.y + b.height)) -
    Math.min(...boxes.map((b) => b.y));
  const quality = lineQuality(routes.map((r) => r.path));
  const { shared, crossings, overlap, bends, length } = quality;
  const obstacles = [...headers, ...cards];
  const valid = () =>
    !cards.some((a, i) => cards.some((b, j) => j < i && intersects(a, b))) &&
    !bounds.some(
      (a, i) =>
        bounds.some((b, j) => j < i && intersects(a, b)) ||
        cards.some((b) => !a.members.includes(b.id) && intersects(a, b)),
    ) &&
    !headers.some((a) => cards.some((b) => intersects(a, b))) &&
    !routes.some(({ path }) =>
      path.some((p, i) => i > 0 && segmentBlocked(path[i - 1], p, obstacles)),
    );
  return {
    positions,
    quality,
    valid,
    routes,
    rank: [
      shared,
      crossings,
      overlap,
      bends,
      length,
      Math.abs(Math.log(w / h / (16 / 9))),
      w * h,
    ],
  };
}

type Candidate = { positions: Positions; outsideColumn?: boolean };

// Сначала все перестановки внутри колонок, затем исключения из правила колонок.
export function improveLayout(
  initial: Positions,
  edges: DiagramRelation[],
  frames: DiagramFrame[],
  alternatives: (conflicts: Set<string>) => Generator<Candidate>,
) {
  if (edges.length < 2) return initial;
  // Общие цели резко удорожают обход препятствий. Учитываем пары стрелок
  // с одной целью и ограничиваем поиск независимо от скорости машины.
  let pairs = 0;
  for (const group of Map.groupBy(edges, (e) => e.target).values())
    pairs += (group.length * (group.length - 1)) / 2;
  const size = Math.max(edges.length, Object.keys(initial).length, pairs);
  // shortcut: на плотных схемах оставляем исходную раскладку, пересмотреть после ускорения трассировки.
  if (size > 20) return initial;
  const limit = size <= 12 ? 12 : size <= 16 ? 3 : 1;
  const base = evaluate(initial, edges, frames);
  const conflicts = new Set<string>();
  for (const i of base.quality.conflicts)
    conflicts.add(edges[i].source).add(edges[i].target);
  let best = base,
    columns = base,
    count = 0;
  for (const candidate of alternatives(conflicts)) {
    if (count++ >= limit) break;
    const next = evaluate(candidate.positions, edges, frames);
    const q = next.quality;
    if (
      q.shared > base.quality.shared ||
      q.crossings > base.quality.crossings ||
      q.overlap > base.quality.overlap
    )
      continue;
    if (
      candidate.outsideColumn &&
      q.shared >= columns.quality.shared &&
      q.crossings >= columns.quality.crossings
    )
      continue;
    const first = next.rank.findIndex((value, i) => value !== best.rank[i]);
    if (first < 0 || next.rank[first] > best.rank[first]) continue;
    if (
      !next.valid() ||
      base.routes.some((r, i) => r.labelAt && !next.routes[i].labelAt)
    )
      continue;
    best = next;
    if (!candidate.outsideColumn) columns = next;
  }
  return best.positions;
}
