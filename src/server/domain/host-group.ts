export function hostGroupKey(node: {
  id: string;
  kind: string;
  placements?: { id: string; kind?: string }[];
}) {
  if (!node.placements?.length)
    return node.kind === 'Service' ? `unplaced:${node.id}` : null;
  return node.placements
    .map((item) => `${item.kind ?? 'host'}:${item.id}`)
    .toSorted()
    .join(',');
}
