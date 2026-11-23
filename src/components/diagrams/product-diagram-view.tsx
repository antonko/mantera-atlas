import { getDatabasePool } from '@/server/db/client';
import { getProductDiagram } from '@/server/domain/product-diagram';
import { automaticLayout } from './automatic-layout';
import { restorePositions } from './positions';
import { ProductDiagram } from './product-diagram';

export async function ProductDiagramView({
  id,
  name,
}: {
  id: string;
  name: string;
}) {
  const graph = await getProductDiagram(getDatabasePool(), id);
  if (!graph.nodes.length) return <p>У продукта пока нет сервисов.</p>;
  const saved = graph.layout?.positions;
  const automatic = graph.nodes.every((n) => saved?.[n.id])
    ? undefined
    : await automaticLayout(graph);
  return (
    <ProductDiagram
      id={id}
      name={name}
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
