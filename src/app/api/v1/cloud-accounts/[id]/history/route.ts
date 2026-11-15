import { getDatabasePool } from '../../../../../../server/db/client';
import { getCloudAccountHistory } from '../../../../../../server/domain/cloud-accounts';
import { handle, json, queryInput } from '../../../transport';
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(async () =>
    json(
      await getCloudAccountHistory(
        getDatabasePool(),
        (await context.params).id,
        queryInput(request),
      ),
    ),
  );
}
