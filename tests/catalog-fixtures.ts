import type { Pool } from 'pg';

export async function clearCatalog(pool: Pool) {
  await pool.query(`
    TRUNCATE service_dependencies, service_integrations, service_data_resources,
      service_clusters, service_hosts, service_repositories, services, products,
      data_resources, external_dependencies, kubernetes_clusters, repositories,
      hosts, cloud_accounts, teams, organizations, external_keys, audit_events
    RESTART IDENTITY
  `);
}
