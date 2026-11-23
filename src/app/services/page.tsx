import { catalogTitles } from '@/components/catalog/page-metadata';
import { CatalogPage } from '@/components/catalog/pages';

export const metadata = { title: catalogTitles.Service };

export const dynamic = 'force-dynamic';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <CatalogPage type="Service" query={await searchParams} />;
}
