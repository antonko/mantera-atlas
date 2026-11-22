const connectionCodes = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
]);

function diagnostics(error: unknown, depth = 0): object {
  if (!(error instanceof Error)) return { type: typeof error };

  const code = 'code' in error ? error.code : undefined;
  const sqlState = typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code);
  // PostgreSQL и обёртки запросов могут включать SQL, параметры и секреты.
  const missingIdentifier =
    code === '42703'
      ? /^column (?:[a-z_][a-z0-9_]*\.)?"?([a-z_][a-z0-9_]{0,62})"?(?: of relation "[a-z_][a-z0-9_]*")? does not exist$/.exec(
          error.message,
        )?.[1]
      : undefined;

  return {
    type:
      error instanceof TypeError
        ? 'TypeError'
        : error instanceof SyntaxError
          ? 'SyntaxError'
          : 'Error',
    code:
      typeof code === 'string' && (sqlState || connectionCodes.has(code))
        ? code
        : undefined,
    missingColumn: missingIdentifier,
    reason:
      /^(APP_ENV_INVALID|DATABASE_URL_INVALID|TEST_DATABASE_URL_INVALID|COMMAND_INVALID|STORED_DATA_INVALID|Query read timeout|Connection terminated unexpectedly|timeout exceeded when trying to connect)$/.test(
        error.message,
      )
        ? error.message
        : undefined,
    cause:
      depth < 3 && error.cause != null
        ? diagnostics(error.cause, depth + 1)
        : undefined,
    errors:
      depth < 3 && error instanceof AggregateError
        ? error.errors.slice(0, 4).map((inner) => diagnostics(inner, depth + 1))
        : undefined,
  };
}

export function formatErrorLog(
  event: string,
  error: unknown,
  operation?: string,
) {
  return JSON.stringify({
    level: 'error',
    event,
    operation,
    ...diagnostics(error),
  });
}

export function logError(event: string, error: unknown, operation?: string) {
  console.log(formatErrorLog(event, error, operation));
}
