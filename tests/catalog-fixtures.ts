import { createMcpHandler } from '@modelcontextprotocol/server';
import type { Pool } from 'pg';
import { getDatabasePool } from '@/server/db/client';
import { createInfrastructureServer } from '@/server/mcp/infrastructure';

const internalTransport = createMcpHandler(async () => {
  const author = await testEditor(getDatabasePool());
  return createInfrastructureServer(getDatabasePool(), {
    id: author.actor_user_id,
    display_name: author.actor_label,
    access_level: 'editor',
    key_id: '00000000-0000-4000-8000-000000000001',
  });
});

export async function clearCatalog(pool: Pool) {
  await pool.query(`
    TRUNCATE diagram_nodes, diagrams, service_dependencies, service_integrations, service_data_resources,
      service_clusters, service_hosts, service_repositories, service_environments, environments, services, products,
      data_resources, external_systems, kubernetes_clusters, repositories,
      hosts, hostings, teams, organizations, external_keys, audit_events
    RESTART IDENTITY; INSERT INTO environments(name,slug) VALUES ('Production','production')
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
  const response = await internalTransport.fetch(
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

export async function testEditor(pool: Pool) {
  const {
    rows: [user],
  } =
    await pool.query(`INSERT INTO atlas_users(issuer,subject,display_name) VALUES('test','editor','Тестовый редактор')
    ON CONFLICT(issuer,subject) DO UPDATE SET display_name=excluded.display_name RETURNING id,display_name`);
  return {
    origin: 'web' as const,
    actor_user_id: String(user.id),
    actor_label: String(user.display_name),
  };
}

export async function confirmArchiveTool<T>(
  name: string,
  args: { id: string | undefined; expected_revision: number; comment?: string },
) {
  const preview = await callTool<{ plan_id: string }>(name, args);
  if (!preview.ok || !preview.data.plan_id) throw Error(preview.raw);
  return callTool<T>(name, { ...args, plan_id: preview.data.plan_id });
}
