import { redirect } from 'next/navigation';
import { entityPaths, type ObjectType } from '@/server/domain/catalog-schema';

export function EntityCreatePage({ type }: { type: ObjectType }) {
  return redirect(`${entityPaths[type]}?create=1`);
}
