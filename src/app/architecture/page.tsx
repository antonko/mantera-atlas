import { PageHeader } from '@/components/ui/page-header';
import { requirePage } from '@/server/auth/session';
import { getArchitecture } from '@/server/db/architecture';
import { getDatabasePool } from '@/server/db/client';
import { ArchitectureDiagram } from './architecture-diagram';

import { layoutGraph } from './layout-graph';

export const metadata = { title: 'Архитектура' };
export const dynamic = 'force-dynamic';

export default async function Architecture() {
  const canEdit = (await requirePage()).access_level === 'editor';
  const graph = await getArchitecture(getDatabasePool());
  return (
    <>
      <PageHeader
        title="Архитектура"
        description="Размещение и связи объектов в production"
      />
      {graph.sites.length ? (
        <ArchitectureDiagram
          canEdit={canEdit}
          layout={await layoutGraph(graph)}
          saved={graph.layout}
          revision={graph.revision}
        />
      ) : (
        <p>Пока нет объектов для схемы.</p>
      )}
    </>
  );
}
