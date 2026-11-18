import { EntityPage } from '@/components/catalog/pages';
export const dynamic = 'force-dynamic';
export default function Page() {
  return <EntityPage type="ExternalDependency" edit />;
}
