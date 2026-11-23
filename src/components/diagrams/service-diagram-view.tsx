import { getDatabasePool } from '@/server/db/client';
import { getServiceDiagram } from '@/server/domain/service-diagram';
import { arrangeService } from './automatic-layout';
import { restorePositions } from './positions';
import { ServiceDiagram } from './service-diagram';

export async function ServiceDiagramView({ id }: { id: string }) {
  const graph = await getServiceDiagram(getDatabasePool(), id);
  const saved = graph.layout?.positions;
  const automatic = graph.nodes.every((node) => saved?.[node.id])
    ? undefined
    : await arrangeService(graph);
  return (
    <ServiceDiagram
      id={id}
      objects={graph.nodes}
      relations={graph.edges}
      initial={restorePositions(
        graph.nodes,
        automatic ?? {},
        graph.layout?.positions,
      )}
      automatic={automatic}
      viewport={graph.layout?.viewport}
      revision={graph.revision}
    />
  );
}
