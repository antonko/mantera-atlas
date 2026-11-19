import { CreateEntityEditor } from '@/components/cloud-accounts/account-editor';
import { LoadError } from '@/components/cloud-accounts/load-error';
import { getDatabasePool } from '@/server/db/client';
import { getEntityRelationOptions } from '@/server/domain/catalog';
import type { ObjectType } from '@/server/domain/catalog-schema';
import { publicError } from '@/server/domain/errors';

export async function EntityCreatePage({ type }: { type: ObjectType }) {
  try {
    const choices = await getEntityRelationOptions(getDatabasePool(), type);
    return <CreateEntityEditor type={type} choices={choices} />;
  } catch (error) {
    return <LoadError message={publicError(error).error.message} />;
  }
}
