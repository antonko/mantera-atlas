import { getDatabasePool } from '../../../../server/db/client';
import {
  createCloudAccount,
  listCloudAccounts,
} from '../../../../server/domain/cloud-accounts';
import { accountResponse, handle, json, queryInput } from '../transport';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return handle(async () =>
    json(await listCloudAccounts(getDatabasePool(), queryInput(request))),
  );
}
export async function POST(request: Request) {
  return handle(async () =>
    accountResponse(
      await createCloudAccount(getDatabasePool(), await request.json(), {
        origin: 'api',
      }),
      true,
    ),
  );
}
