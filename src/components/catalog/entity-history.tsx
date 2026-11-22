import { AccountHistory } from '@/components/cloud-accounts/history';
import { LoadError } from '@/components/cloud-accounts/load-error';
import { getDatabasePool } from '@/server/db/client';
import { listChanges } from '@/server/domain/catalog';
import type { Entity, ObjectType } from '@/server/domain/catalog-schema';
import { reportPublicError } from '@/server/domain/errors';

export async function EntityHistory({
  object,
  type,
}: {
  object: Entity;
  type: ObjectType;
}) {
  try {
    const initial = await listChanges(getDatabasePool(), {
      object_id: object.id,
    });
    return (
      <AccountHistory
        initial={initial}
        id={object.id}
        revision={object.revision}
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
