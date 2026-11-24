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

export async function ServiceDiagramView({ id }: { id: string }) {
  const graph = await getServiceDiagram(getDatabasePool(), id);
  const count = (kind: (typeof graph.nodes)[number]['kind']) =>
    graph.nodes.filter((object) => object.kind === kind).length;
  return (
    <DiagramCanvas
      id={id}
      label="Схема сервиса"
      summary={`Зависимости · ${count('Service') - 1}　 Хранилища · ${count('DataResource')}　 Внешние · ${count('ExternalSystem')}`}
      frames={serviceFrames(graph.nodes)}
      objects={graph.nodes}
      relations={graph.edges}
      {...(await initialLayout(graph, arrangeService))}
      revision={graph.revision}
      save={saveServiceDiagram}
      arrange={arrangeServiceDiagram}
    />
  );
}
