import { ZodError, type ZodType } from 'zod';
import { logError } from '@/server/log-error';
import type { DomainErrorBody } from './cloud-account-schema';

export class DomainError extends Error {
  constructor(
    public status: number,
    public body: DomainErrorBody,
  ) {
    super(body.message);
  }
}
export function publicError(error: unknown): {
  status: number;
  error: DomainErrorBody;
} {
  if (error instanceof DomainError)
    return { status: error.status, error: error.body };
  if (error instanceof ZodError)
    return {
      status: 400,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте заполнение полей',
        issues: error.issues.map((issue) => ({
          path: issue.path.map((part) =>
            typeof part === 'number' ? part : String(part),
          ),
          message: issue.message,
        })),
      },
    };
  if (error instanceof SyntaxError)
    return {
      status: 400,
      error: { code: 'INVALID_JSON', message: 'Некорректный JSON' },
    };
  return {
    status: 503,
    error: {
      code: 'SERVICE_UNAVAILABLE',
      message: 'Не удалось выполнить запрос. Повторите попытку позже.',
    },
  };
}

export function reportPublicError(
  error: unknown,
  event: string,
  operation: string,
) {
  const failure = publicError(error);
  if (failure.status >= 500 || error instanceof SyntaxError)
    logError(event, error, operation);
  return failure;
}

export function parseStored<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new Error('STORED_DATA_INVALID', { cause: result.error });
  return result.data;
}
