import { getDatabasePool } from '../../../../../../server/db/client';
import { operateCloudAccount } from '../../../../../../server/domain/cloud-accounts';
import { accountResponse, handle, revisionBody } from '../../../transport';
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(async () =>
    accountResponse(
      await operateCloudAccount(
        getDatabasePool(),
        (await context.params).id,
        'restore',
        await revisionBody(request),
        { origin: 'api' },
      ),
    ),
  );
}
