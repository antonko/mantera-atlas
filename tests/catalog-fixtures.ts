import type { Pool } from 'pg';
import { POST } from '@/app/api/mcp/route';

export async function clearCatalog(pool: Pool) {
  await pool.query(`
    TRUNCATE diagram_nodes, diagrams, service_dependencies, service_integrations, service_data_resources,
      service_clusters, service_hosts, service_repositories, services, products,
      data_resources, external_dependencies, kubernetes_clusters, repositories,
      hosts, cloud_accounts, teams, organizations, external_keys, audit_events
    RESTART IDENTITY
  `);
}

export async function mcpRequest(
  method: string,
  params: unknown,
  agent?: string,
) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };
  if (agent !== undefined) headers['x-atlas-agent'] = agent;
  const response = await POST(
    new Request('http://atlas/api/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
  const body = await response.text();
  const payload = JSON.parse(
    body.includes('data:')
      ? (body
          .split('\n')
          .find((line) => line.startsWith('data: '))
          ?.slice(6) ?? '{}')
      : body,
  );
  return { body, payload };
}

export async function callTool<T>(
  name: string,
  args: unknown = {},
  agent?: string,
): Promise<{ ok: boolean; data: T; raw: string }> {
  const { body, payload } = await mcpRequest(
    'tools/call',
    { name, arguments: args },
    agent,
  );
  if (payload.error)
    return { ok: false, data: { error: payload.error } as T, raw: body };
  const result = payload.result;
  const data = (() => {
    try {
      return JSON.parse(result.content[0].text) as T;
    } catch {
      return { error: { code: 'VALIDATION_ERROR' } } as T;
    }
  })();
  return { ok: result.isError !== true, data, raw: body };
}
