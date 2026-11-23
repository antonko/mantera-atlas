import { catalogTitles } from '@/components/catalog/page-metadata';
import { CatalogPage } from '@/components/catalog/pages';

export const metadata = { title: catalogTitles.DataResource };

export const dynamic = 'force-dynamic';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <CatalogPage type="DataResource" query={await searchParams} />;
}
