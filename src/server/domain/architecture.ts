import type { ObjectType } from './catalog-schema';

type Kind = Extract<
  ObjectType,
  'Hosting' | 'Host' | 'KubernetesCluster' | 'Service' | 'DataResource'
>;
export type ArchitectureNode = {
  id: string;
  kind: Kind;
  name: string;
  slug: string;
};
type Edge = {
  source: string;
  target: string;
  relation: 'hosted_in' | 'runs_on' | 'uses';
};
export type ArchitectureSnapshot = { nodes: ArchitectureNode[]; edges: Edge[] };
export type Placement = {
  id: string;
  object?: ArchitectureNode;
  hosts?: ArchitectureNode[];
  children: Placement[];
};

export function projectArchitecture({ nodes, edges }: ArchitectureSnapshot) {
  const objects = new Map(nodes.map((n) => [n.id, n]));
  const links = edges.filter(
    (e) => objects.has(e.source) && objects.has(e.target),
  );
  const placements = links.filter((e) => e.relation !== 'uses');
  const children = Map.groupBy(placements, (e) => e.target);
  const placed = new Set(placements.map((e) => e.source));
  const instances = new Map<string, string[]>();
  function branch(object: ArchitectureNode, parent: string): Placement {
    const id = `${parent}/${object.id}`;
    const copies = instances.get(object.id) ?? [];
    copies.push(id);
    instances.set(object.id, copies);
    const members = (children.get(object.id) ?? []).flatMap(
      (edge) => objects.get(edge.source) ?? [],
    );
    return { id, object, children: contents(members, id) };
  }
  function contents(members: ArchitectureNode[], parent: string) {
    const hosts: ArchitectureNode[] = [];
    const result: Placement[] = [];
    for (const node of members) {
      if (node.kind === 'Host' && !children.has(node.id)) hosts.push(node);
      else result.push(branch(node, parent));
    }
    if (hosts.length)
      result.push({ id: `${parent}/idle`, hosts, children: [] });
    return result;
  }
  const roots = nodes.filter((n) => !placed.has(n.id));
  const sites = roots
    .filter((n) => n.kind === 'Hosting')
    .map((n) => branch(n, ''));
  const loose = contents(
    roots.filter((n) => n.kind !== 'Hosting'),
    'unplaced',
  );
  if (loose.length) sites.push({ id: 'unplaced', children: loose });
  const uses = links
    .filter((e) => e.relation === 'uses')
    .flatMap((e) =>
      (instances.get(e.source) ?? []).flatMap((source) =>
        (instances.get(e.target) ?? []).map((target) => ({ source, target })),
      ),
    );
  return { sites, uses };
}
