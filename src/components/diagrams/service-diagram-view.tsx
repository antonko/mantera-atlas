import {
  arrangeServiceDiagram,
  saveServiceDiagram,
} from '@/app/services/diagram-actions';
import { getDatabasePool } from '@/server/db/client';
import { getServiceDiagram } from '@/server/domain/service-diagram';
import { arrangeService } from './automatic-layout';
import { DiagramCanvas } from './diagram-canvas';
import { serviceFrames } from './frames';
import { initialLayout } from './positions';

export async function ServiceDiagramView({
  id,
  canEdit,
  environment,
}: {
  id: string;
  canEdit: boolean;
  environment: string;
}) {
  const graph = await getServiceDiagram(getDatabasePool(), id, environment);
  const dependencies = graph.edges.filter(
    (edge) => edge.relation === 'depends_on',
  );
  const incoming = dependencies.filter((edge) => edge.target === id).length;
  const count = (kind: (typeof graph.nodes)[number]['kind']) =>
    graph.nodes.filter((object) => object.kind === kind).length;
  return (
    <DiagramCanvas
      canEdit={canEdit}
      id={id}
      label="Схема сервиса"
      summary={`Зависит от · ${dependencies.length - incoming}　 Зависят от сервиса · ${incoming}　 Хранилища · ${count('DataResource')}　 Внешние · ${count('ExternalSystem')}`}
      frames={serviceFrames(graph.nodes)}
      objects={graph.nodes}
      relations={graph.edges}
      {...(await initialLayout(graph, arrangeService))}
      revision={graph.revision}
      save={saveServiceDiagram.bind(null, environment)}
      arrange={arrangeServiceDiagram.bind(null, environment)}
    />
  );
}
