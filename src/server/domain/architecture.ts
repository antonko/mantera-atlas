type Kind =
  | 'Hosting'
  | 'Host'
  | 'KubernetesCluster'
  | 'Service'
  | 'DataResource'
  | 'ExternalSystem'
  | 'Product';
export type ArchitectureNode = {
  id: string;
  kind: Kind;
  name: string;
  slug: string;
};
type Relation =
  | 'hosted_in'
  | 'runs_on'
  | 'part_of'
  | 'depends_on'
  | 'uses'
  | 'integrates_with';
type Edge = { source: string; target: string; relation: Relation };
export type ArchitectureSnapshot = { nodes: ArchitectureNode[]; edges: Edge[] };

export function projectArchitecture(snapshot: ArchitectureSnapshot) {
  const active = new Set(snapshot.nodes.map((node) => node.id));
  const edges = snapshot.edges.filter(
    (edge) => active.has(edge.source) && active.has(edge.target),
  );
  const products = new Set(
    edges
      .filter((edge) => edge.relation === 'part_of')
      .map((edge) => edge.target),
  );
  const nodes = snapshot.nodes.filter(
    (node) => node.kind !== 'Product' || products.has(node.id),
  );
  const parents = Map.groupBy(
    edges.filter((e) => e.relation === 'hosted_in' || e.relation === 'runs_on'),
    (e) => e.source,
  );
  const groups = new Map<
    string,
    { id: string; site: string | null; kind: Kind; members: string[] }
  >();
  for (const node of nodes) {
    if (node.kind === 'Hosting' || node.kind === 'Product') continue;
    const placement = parents.get(node.id);
    if (placement?.some((edge) => edge.relation === 'runs_on')) continue;
    const site = placement?.[0]?.target ?? null;
    const id = `${site ?? 'outside'}/${node.kind}`;
    const group = groups.get(id) ?? { id, site, kind: node.kind, members: [] };
    group.members.push(node.id);
    groups.set(id, group);
  }
  return { nodes, edges, groups: [...groups.values()] };
}
export type ArchitectureMap = ReturnType<typeof projectArchitecture>;
