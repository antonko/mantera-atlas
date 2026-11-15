import { z } from 'zod';
import type { CloudAccount } from '../../../server/domain/cloud-account-schema';
import { DomainError, publicError } from '../../../server/domain/errors';

export function json(
  value: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
) {
  return Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store', ...extraHeaders },
  });
}
export function accountResponse(account: CloudAccount, created = false) {
  return json(account, created ? 201 : 200, {
    ETag: `"${account.revision}"`,
    ...(created ? { Location: `/api/v1/cloud-accounts/${account.id}` } : {}),
  });
}
export async function handle(operation: () => Promise<Response>) {
  try {
    return await operation();
  } catch (error) {
    const failure = publicError(error);
    return json({ error: failure.error }, failure.status);
  }
}
export function queryInput(request: Request) {
  const params = new URL(request.url).searchParams;
  if ([...params.keys()].some((key) => params.getAll(key).length > 1))
    throw new DomainError(400, {
      code: 'INVALID_QUERY',
      message: 'Параметр запроса повторяется',
    });
  return Object.fromEntries(params);
}
export async function revisionBody(request: Request) {
  const body = z.record(z.string(), z.unknown()).parse(await request.json());
  const ifMatch = request.headers.get('if-match');
  if (ifMatch !== null) {
    const match = /^"([1-9]\d*)"$/.exec(ifMatch);
    if (!match || !Number.isSafeInteger(Number(match[1])))
      throw new DomainError(400, {
        code: 'INVALID_ETAG',
        message: 'If-Match должен содержать сильный ETag вида "1"',
      });
    const revision = Number(match[1]);
    if (
      body.expected_revision !== undefined &&
      body.expected_revision !== revision
    )
      throw new DomainError(400, {
        code: 'REVISION_MISMATCH',
        message: 'If-Match и expected_revision не совпадают',
      });
    body.expected_revision = revision;
  }
  if (body.expected_revision === undefined)
    throw new DomainError(428, {
      code: 'REVISION_REQUIRED',
      message: 'Укажите expected_revision или If-Match',
    });
  return body;
}
