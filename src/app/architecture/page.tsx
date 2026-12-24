import { EnvironmentPicker } from '@/components/catalog/environment-picker';
import { PageHeader } from '@/components/ui/page-header';
import { requirePage } from '@/server/auth/session';
import { getArchitecture } from '@/server/db/architecture';
import { getDatabasePool } from '@/server/db/client';
import { relationOptions } from '@/server/domain/catalog';
import { ArchitectureDiagram } from './architecture-diagram';

import { layoutGraph } from './layout-graph';

export const metadata = { title: 'Архитектура' };
export const dynamic = 'force-dynamic';

export default async function Architecture({
  searchParams,
}: {
  searchParams: Promise<{ env?: string }>;
}) {
  const canEdit = (await requirePage()).access_level === 'editor';
  const [options, { env }] = await Promise.all([
    relationOptions(getDatabasePool(), ['Environment']),
    searchParams,
  ]);
  if (env && !options.some((o) => o.slug === env))
    return <p>Окружение не найдено. Проверьте ссылку.</p>;
  const environment = env || 'production';
  const graph = await getArchitecture(getDatabasePool(), environment);
  return (
    <>
      <PageHeader title="Архитектура" description="Размещение и связи объектов">
        <EnvironmentPicker value={environment} options={options} />
      </PageHeader>
      {graph.sites.length ? (
        <ArchitectureDiagram
          key={environment}
          environment={environment}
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
