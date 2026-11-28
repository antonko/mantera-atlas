import { randomUUID } from 'node:crypto';

export function logMcp(
  event: 'MCP_REQUEST' | 'MCP_TOOL' | 'MCP_KEY',
  data: {
    request_id: string;
    user_id?: string;
    key_id?: string;
    operation: string;
    outcome: 'success' | 'denied' | 'error';
    status: number;
    duration_ms: number;
  },
) {
  console.log(
    JSON.stringify({
      level: 'info',
      event,
      timestamp: new Date().toISOString(),
      ...data,
    }),
  );
}
export const mcpRequestId = () => randomUUID();
