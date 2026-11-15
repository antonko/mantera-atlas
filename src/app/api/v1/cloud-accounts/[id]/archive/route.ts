import { accountResponse, handle, revisionBody } from '@/app/api/v1/transport';
import { getDatabasePool } from '@/server/db/client';
import { operateCloudAccount } from '@/server/domain/cloud-accounts';
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(async () =>
    accountResponse(
      await operateCloudAccount(
        getDatabasePool(),
        (await context.params).id,
        'archive',
        await revisionBody(request),
        { origin: 'api' },
      ),
    ),
  );
}
