import { arrangeDiagram, saveDiagram } from '@/app/products/diagram-actions';
import { getDatabasePool } from '@/server/db/client';
import { getProductDiagram } from '@/server/domain/product-diagram';
import { automaticLayout } from './automatic-layout';
import { DiagramCanvas } from './diagram-canvas';
import { initialLayout } from './positions';

export async function ProductDiagramView({
  canEdit,
  environment,
  id,
  name,
}: {
  id: string;
  canEdit: boolean;
  environment: string;
  name: string;
}) {
  const graph = await getProductDiagram(getDatabasePool(), id, environment);
  if (!graph.nodes.length) return <p>У продукта пока нет сервисов.</p>;
  const services = graph.nodes.filter((object) => object.member);
  const storages = graph.nodes.filter(
    (object) => object.kind === 'DataResource',
  ).length;
  return (
    <DiagramCanvas
      canEdit={canEdit}
      id={id}
      label="Схема продукта"
      frames={[{ key: id, label: name, members: services.map((n) => n.id) }]}
      summary={`Сервисы · ${services.length}　 Хранилища · ${storages}　 Внешние · ${graph.nodes.length - services.length - storages}　 Связи · ${graph.edges.length}`}
      objects={graph.nodes}
      relations={graph.edges}
      {...(await initialLayout(graph, automaticLayout))}
      revision={graph.revision}
      save={saveDiagram.bind(null, environment)}
      arrange={arrangeDiagram.bind(null, environment)}
    />
  );
}
