import { CatalogHistory } from '@/components/hostings/history';
import { LoadError } from '@/components/hostings/load-error';
import { getDatabasePool } from '@/server/db/client';
import { listChanges } from '@/server/domain/catalog';
import type { Entity, ObjectType } from '@/server/domain/catalog-schema';
import { reportPublicError } from '@/server/domain/errors';

export async function EntityHistory({
  canEdit,
  object,
  type,
}: {
  canEdit: boolean;
  object: Entity;
  type: ObjectType;
}) {
  try {
    const pool = getDatabasePool();
    const environment =
      'environment' in object ? object.environment : undefined;
    const [own, incoming, allEnvironments] = await Promise.all([
      listChanges(pool, { object_id: object.id, environment, scope: 'own' }),
      listChanges(pool, { object_id: object.id, scope: 'incoming' }),
      environment
        ? listChanges(pool, { object_id: object.id, scope: 'own' })
        : undefined,
    ]);
    return (
      <CatalogHistory
        canEdit={canEdit}
        environment={environment}
        initial={{ own, incoming, allEnvironments }}
        id={object.id}
        revision={object.revision}
        name={object.name}
        slug={object.slug}
        type={type}
      />
    );
  } catch (error) {
    return (
      <LoadError
        message={
          reportPublicError(error, 'PAGE_LOAD_FAILED', 'entity_history').error
            .message
        }
      />
    );
  }
}
