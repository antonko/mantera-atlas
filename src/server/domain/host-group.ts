export function hostGroupKey(node: {
  kind: string;
  placements?: { id: string; kind?: string }[];
}) {
  if (node.kind !== 'Service' || !node.placements?.length) return null;
  return node.placements
    .map((item) => `${item.kind ?? 'host'}:${item.id}`)
    .toSorted()
    .join(',');
}
