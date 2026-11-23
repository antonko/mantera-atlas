import { catalogTitles } from '@/components/catalog/page-metadata';
import { CatalogPage } from '@/components/catalog/pages';

export const metadata = { title: catalogTitles.KubernetesCluster };

export const dynamic = 'force-dynamic';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <CatalogPage type="KubernetesCluster" query={await searchParams} />;
}
