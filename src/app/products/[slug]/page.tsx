import { entityMetadata } from '@/components/catalog/page-metadata';
import { EntityPage } from '@/components/catalog/pages';

export const generateMetadata = entityMetadata('Product');

export const dynamic = 'force-dynamic';
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ env?: string; tab?: string | string[] }>;
}) {
  const [{ slug }, { tab, env }] = await Promise.all([params, searchParams]);
  return <EntityPage type="Product" slug={slug} tab={tab} environment={env} />;
}
