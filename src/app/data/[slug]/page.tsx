import { entityMetadata } from '@/components/catalog/page-metadata';
import { EntityPage } from '@/components/catalog/pages';

export const generateMetadata = entityMetadata('DataResource');

export const dynamic = 'force-dynamic';
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ slug }, { tab }] = await Promise.all([params, searchParams]);
  return <EntityPage type="DataResource" slug={slug} tab={tab} />;
}
