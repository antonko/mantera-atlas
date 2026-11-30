import { Suspense } from 'react';
import { LoadError } from '@/components/hostings/load-error';
import Home from '@/components/shell/home';
import { ContentState } from '@/components/ui/content-state';
import { PageHeader } from '@/components/ui/page-header';
import { requirePage } from '@/server/auth/session';
import { getDatabasePool } from '@/server/db/client';
import {
  readOverviewCounts,
  readRecentlyChangedObjects,
} from '@/server/db/overview';
import { reportPublicError } from '@/server/domain/errors';

const title = 'Обзор';
export const metadata = { title };

export default async function HomePage() {
  await requirePage();
  return (
    <>
      <PageHeader title={title} />
      <Suspense
        fallback={
          <ContentState
            kind="loading"
            title="Загружаем обзор"
            description="Читаем каталог и журнал изменений"
          />
        }
      >
        <OverviewResults />
      </Suspense>
    </>
  );
}

async function OverviewResults() {
  try {
    const pool = getDatabasePool();
    const [overview, recentObjects] = await Promise.all([
      readOverviewCounts(pool),
      readRecentlyChangedObjects(pool),
    ]);
    return <Home overview={overview} recentObjects={recentObjects} />;
  } catch (error) {
    return (
      <LoadError
        message={
          reportPublicError(error, 'PAGE_LOAD_FAILED', 'overview').error.message
        }
      />
    );
  }
}
