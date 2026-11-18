import { EntityPage } from '@/components/catalog/pages';
export const dynamic = 'force-dynamic';
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <EntityPage type="KubernetesCluster" slug={(await params).slug} edit />
  );
}
