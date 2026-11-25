import { runtimeLabels } from '@/components/hostings/labels';
import type {
  DiagramObject,
  ServicePlacement,
} from '@/server/domain/diagram-layout';
import { hostGroupKey } from '@/server/domain/host-group';

export type DiagramFrame = { key: string; label: string; members: string[] };

export function placementLabel(placements: ServicePlacement[]) {
  const unique = new Map(
    placements.map((item) => [
      `${item.kind}:${item.id}:${item.runtime ?? ''}`,
      item,
    ]),
  );
  const withRuntime = new Set(
    placements.filter((item) => item.runtime).map((item) => item.id),
  );
  return [...unique.values()]
    .filter((item) => item.runtime || !withRuntime.has(item.id))
    .toSorted(
      (a, b) => a.name.localeCompare(b.name, 'ru') || a.id.localeCompare(b.id),
    )
    .map((item) =>
      item.runtime
        ? `${item.name} · ${runtimeLabels[item.runtime]}`
        : item.name,
    )
    .join(', ');
}

export function serviceFrames(nodes: DiagramObject[]): DiagramFrame[] {
  const frames: DiagramFrame[] = [];
  for (const [key, group] of Map.groupBy(nodes, hostGroupKey)) {
    if (key)
      frames.push({
        key,
        label:
          placementLabel(group.flatMap((n) => n.placements ?? [])) ||
          'Размещение не указано',
        members: group.map((n) => n.id),
      });
  }
  return frames;
}
