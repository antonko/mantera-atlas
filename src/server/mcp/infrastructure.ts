import {
  McpServer,
  type StandardSchemaWithJSON,
} from '@modelcontextprotocol/server';
import type { Pool } from 'pg';
import type { McpPrincipal } from '@/server/auth/mcp';
import type { AccessLevel, UserSession } from '@/server/db/auth';
import {
  catalogOperations,
  executeCatalogOperation,
} from '@/server/domain/catalog-operations';
import { reportPublicError } from '@/server/domain/errors';

export const toolAccess = Object.fromEntries(
  catalogOperations.map((op) => [op.name, op.access]),
);

export function createInfrastructureServer(
  pool: Pool,
  principal: McpPrincipal,
) {
  const server = new McpServer({ name: 'atlas', version: '0.2.0' });

  function register(operation: {
    name: string;
    description: string;
    schema: StandardSchemaWithJSON;
    access: AccessLevel;
    handler: (
      pool: Pool,
      input: unknown,
      user: UserSession,
    ) => Promise<unknown>;
  }) {
    server.registerTool<StandardSchemaWithJSON, StandardSchemaWithJSON>(
      operation.name,
      { description: operation.description, inputSchema: operation.schema },
      async (input: unknown) => {
        try {
          const result = await executeCatalogOperation(
            pool,
            operation,
            input,
            () => principal,
          );
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(result) }],
          };
        } catch (error) {
          const failure = reportPublicError(
            error,
            'MCP_TOOL_FAILED',
            operation.name,
          );
          return {
            isError: true as const,
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify({ error: failure.error }),
              },
            ],
          };
        }
      },
    );
  }

  for (const operation of catalogOperations) register(operation);
  return server;
}
