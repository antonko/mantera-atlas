import type { DiagramCardData, DiagramRelation } from './diagram-layout';

// Общая схема может быть шире 50 000 единиц даже на обычном каталоге.
export const architectureMinZoom = 0.003;

export type ArchitectureNode =
  | (Pick<DiagramCardData, 'id' | 'name' | 'slug'> & {
      kind: 'Hosting' | 'Host' | 'KubernetesCluster';
    })
  | (DiagramCardData & { kind: 'Service' | 'DataResource' });
type ArchitectureRelation = Extract<
  DiagramRelation['relation'],
  'depends_on' | 'uses'
>;
type Edge = Omit<DiagramRelation, 'relation'> & {
  relation: 'hosted_in' | 'runs_on' | ArchitectureRelation;
};
export type ArchitectureSnapshot = { nodes: ArchitectureNode[]; edges: Edge[] };
export type Placement = {
  id: string;
  object?: ArchitectureNode;
  children: Placement[];
};

export function projectArchitecture(
  { nodes, edges }: ArchitectureSnapshot,
  scope?: { environment: string; assigned: string[] },
) {
  if (scope) {
    const parents = Map.groupBy(
      edges.filter((e) => e.relation !== 'depends_on'),
      (e) => e.source,
    );
    // Общие площадки видны во всех использующих их средах. Ресурсы без
    // потребителей остаются на исходной схеме production до привязки.
    function ancestors(ids: string[]) {
      const seen = new Set(ids);
      for (const id of seen)
        for (const edge of parents.get(id) ?? []) seen.add(edge.target);
      return seen;
    }
    const visible = ancestors(
      nodes.filter((n) => n.kind === 'Service').map((n) => n.id),
    );
    const associated = ancestors(scope.assigned);
    nodes = nodes.filter(
      (n) =>
        visible.has(n.id) ||
        (scope.environment === 'production' && !associated.has(n.id)),
    );
  }
  const objects = new Map(nodes.map((n) => [n.id, n]));
  const links = edges.filter(
    (e) => objects.has(e.source) && objects.has(e.target),
  );
  const placements = links.filter(
    (e) => e.relation === 'hosted_in' || e.relation === 'runs_on',
  );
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
    return {
      id,
      object,
      children: members.map((member) => branch(member, id)),
    };
  }
  const roots = nodes.filter((n) => !placed.has(n.id));
  const sites = roots
    .filter((n) => n.kind === 'Hosting')
    .map((n) => branch(n, ''));
  const loose = roots
    .filter((n) => n.kind !== 'Hosting')
    .map((n) => branch(n, 'unplaced'));
  if (loose.length) sites.push({ id: 'unplaced', children: loose });
  const relations = links.flatMap(({ source, target, relation, purpose }) => {
    if (relation !== 'uses' && relation !== 'depends_on') return [];
    return (instances.get(source) ?? []).flatMap((from) =>
      (instances.get(target) ?? []).map((to) => ({
        source: from,
        target: to,
        relation,
        purpose,
      })),
    );
  });
  return { sites, relations };
}
