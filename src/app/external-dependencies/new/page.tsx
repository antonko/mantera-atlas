import { EntityCreatePage } from '@/components/catalog/entity-create-page';
export const dynamic = 'force-dynamic';
export default function Page() {
  return <EntityCreatePage type="ExternalDependency" />;
}
