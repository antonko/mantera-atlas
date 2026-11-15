import { getDatabasePool } from '../../../../server/db/client';
import { listChanges } from '../../../../server/domain/cloud-accounts';
import { handle, json, queryInput } from '../transport';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return handle(async () =>
    json(await listChanges(getDatabasePool(), queryInput(request))),
  );
}
