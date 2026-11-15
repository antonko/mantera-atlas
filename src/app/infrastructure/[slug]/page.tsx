import { notFound } from 'next/navigation';
import { AccountEditor } from '../../../components/cloud-accounts/account-editor';
import { LoadError } from '../../../components/cloud-accounts/load-error';
import { getDatabasePool } from '../../../server/db/client';
import { getCloudAccountBySlug } from '../../../server/domain/cloud-accounts';
import { DomainError, publicError } from '../../../server/domain/errors';
export const dynamic = 'force-dynamic';
export default async function AccountPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  try {
    return (
      <AccountEditor
        initial={
          await getCloudAccountBySlug(getDatabasePool(), (await params).slug)
        }
      />
    );
  } catch (error) {
    if (error instanceof DomainError && error.status === 404) notFound();
    return <LoadError message={publicError(error).error.message} />;
  }
}
