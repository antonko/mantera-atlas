import { CatalogPage } from '@/components/catalog/pages';
export const dynamic = 'force-dynamic';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <CatalogPage type="ExternalDependency" query={await searchParams} />;
}
