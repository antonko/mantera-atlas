import { getDatabasePool } from '../../../../../server/db/client';
import {
  getCloudAccount,
  updateCloudAccount,
} from '../../../../../server/domain/cloud-accounts';
import { accountResponse, handle, revisionBody } from '../../transport';

type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, context: Context) {
  return handle(async () =>
    accountResponse(
      await getCloudAccount(getDatabasePool(), (await context.params).id),
    ),
  );
}
export async function PUT(request: Request, context: Context) {
  return handle(async () =>
    accountResponse(
      await updateCloudAccount(
        getDatabasePool(),
        (await context.params).id,
        await revisionBody(request),
        { origin: 'api' },
      ),
    ),
  );
}
