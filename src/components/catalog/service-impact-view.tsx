import { ContentState } from '@/components/ui/content-state';
import { getDatabasePool } from '@/server/db/client';
import { reportPublicError } from '@/server/domain/errors';
import { getServiceImpact } from '@/server/domain/service-impact';
import { ServiceImpactList } from './service-impact-list';

export async function ServiceImpactView({
  id,
  environment,
}: {
  id: string;
  environment: string;
}) {
  try {
    const impact = await getServiceImpact(getDatabasePool(), id, environment);
    return <ServiceImpactList impact={impact} />;
  } catch (error) {
    return (
      <ContentState
        kind="error"
        title="Не удалось показать влияние"
        description={
          reportPublicError(error, 'PAGE_LOAD_FAILED', 'service-impact').error
            .message
        }
      />
    );
  }
}
