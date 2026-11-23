import { McpServer } from '@modelcontextprotocol/server';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  createEntity,
  findEntitiesByExternalKeys,
  getEntity,
  getEntityHistory,
  getRelations,
  listEntities,
  operateEntity,
  searchCatalog,
  updateEntity,
} from '@/server/domain/catalog';
import {
  catalogSearchSchema,
  createSchemas,
  entityQuerySchemas,
  objectTypeSchema,
  updateSchemas,
} from '@/server/domain/catalog-schema';
import {
  changesQuerySchema,
  createAccountSchema,
  externalKeysQuerySchema,
  historyQuerySchema,
  operationSchema,
  revertSchema,
  updateAccountSchema,
  uuidSchema,
} from '@/server/domain/cloud-account-schema';
import {
  createCloudAccount,
  getCloudAccount,
  getCloudAccountHistory,
  listChanges,
  listCloudAccounts,
  operateCloudAccount,
  updateCloudAccount,
} from '@/server/domain/cloud-accounts';
import {
  applyChanges,
  applyChangesSchema,
  describeCatalog,
  desiredStateSchema,
  planChanges,
} from '@/server/domain/desired-state';
import { DomainError, reportPublicError } from '@/server/domain/errors';
import { getServiceImpact } from '@/server/domain/service-impact';

const idField = { id: uuidSchema };
const agentNameLimit = 200;

function agentName(header: string | null) {
  if (header === null) return null;
  const name = header.trim();
  if (name.length === 0) return null;
  if (name.length > agentNameLimit)
    throw new DomainError(400, {
      code: 'VALIDATION_ERROR',
      message: 'Имя агента длиннее 200 символов',
    });
  return name;
}

async function run(name: string, operation: () => Promise<unknown>) {
  try {
    return {
      content: [
        { type: 'text' as const, text: JSON.stringify(await operation()) },
      ],
    };
  } catch (error) {
    const failure = reportPublicError(error, 'MCP_TOOL_FAILED', name);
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
}

export function createInfrastructureServer(
  pool: Pool,
  agentHeader: string | null,
) {
  const server = new McpServer({ name: 'atlas', version: '0.2.0' });
  const writeContext = () => ({
    origin: 'mcp' as const,
    actor_label: agentName(agentHeader),
  });

  server.registerTool(
    'list_cloud_accounts',
    {
      description:
        'Список облачных аккаунтов с поиском q (название, площадка, ID, домены ссылок, внешние ключи), фильтрами archive и attention и пагинацией.',
      inputSchema: entityQuerySchemas.CloudAccount,
    },
    async (query) =>
      run('list_cloud_accounts', () => listCloudAccounts(pool, query)),
  );
  server.registerTool(
    'get_cloud_account',
    {
      description: 'Карточка облачного аккаунта по UUID.',
      inputSchema: z.strictObject(idField),
    },
    async ({ id }) => run('get_cloud_account', () => getCloudAccount(pool, id)),
  );
  server.registerTool(
    'create_cloud_account',
    {
      description:
        'Создать облачный аккаунт. Повтор занятого slug не создаёт второй объект.',
      inputSchema: createAccountSchema,
    },
    async (input) =>
      run('create_cloud_account', () =>
        createCloudAccount(pool, input, writeContext()),
      ),
  );
  server.registerTool(
    'update_cloud_account',
    {
      description:
        'Заменить поля облачного аккаунта. Нужна актуальная expected_revision.',
      inputSchema: updateAccountSchema.extend(idField),
    },
    async ({ id, ...input }) =>
      run('update_cloud_account', () =>
        updateCloudAccount(pool, id, input, writeContext()),
      ),
  );
  server.registerTool(
    'archive_cloud_account',
    {
      description: 'Архивировать облачный аккаунт, не удаляя его.',
      inputSchema: operationSchema.extend(idField),
    },
    async ({ id, ...input }) =>
      run('archive_cloud_account', () =>
        operateCloudAccount(pool, id, 'archive', input, writeContext()),
      ),
  );
  server.registerTool(
    'restore_cloud_account',
    {
      description: 'Вернуть облачный аккаунт из архива.',
      inputSchema: operationSchema.extend(idField),
    },
    async ({ id, ...input }) =>
      run('restore_cloud_account', () =>
        operateCloudAccount(pool, id, 'restore', input, writeContext()),
      ),
  );
  server.registerTool(
    'revert_cloud_account',
    {
      description:
        'Откатить облачный аккаунт к прежней ревизии новым событием.',
      inputSchema: revertSchema.extend(idField),
    },
    async ({ id, ...input }) =>
      run('revert_cloud_account', () =>
        operateCloudAccount(pool, id, 'revert', input, writeContext()),
      ),
  );
  server.registerTool(
    'list_cloud_account_history',
    {
      description: 'История одного облачного аккаунта.',
      inputSchema: historyQuerySchema.extend(idField),
    },
    async ({ id, ...query }) =>
      run('list_cloud_account_history', () =>
        getCloudAccountHistory(pool, id, query),
      ),
  );
  server.registerTool(
    'list_changes',
    {
      description: 'Общий журнал объектов каталога.',
      inputSchema: changesQuerySchema,
    },
    async (query) => run('list_changes', () => listChanges(pool, query)),
  );
  for (const [type, singular, plural] of [
    ['Team', 'team', 'teams'],
    ['Organization', 'organization', 'organizations'],
    ['Product', 'product', 'products'],
    ['Service', 'service', 'services'],
    ['Host', 'host', 'hosts'],
    ['Repository', 'repository', 'repositories'],
    ['KubernetesCluster', 'kubernetes_cluster', 'kubernetes_clusters'],
    ['DataResource', 'data_resource', 'data_resources'],
    ['ExternalDependency', 'external_dependency', 'external_dependencies'],
  ] as const) {
    server.registerTool(
      `list_${plural}`,
      {
        description: `Список ${plural} с серверными фильтрами и пагинацией.`,
        inputSchema: entityQuerySchemas[type],
      },
      async (input: unknown) =>
        run(`list_${plural}`, () => listEntities(pool, type, input)),
    );
    server.registerTool(
      `get_${singular}`,
      {
        description: `Прочитать ${type} по UUID.`,
        inputSchema: z.strictObject(idField),
      },
      async ({ id }) => run(`get_${singular}`, () => getEntity(pool, type, id)),
    );
    server.registerTool(
      `create_${singular}`,
      {
        description: `Создать ${type}. Повтор slug или внешнего ключа возвращает конфликт.`,
        inputSchema: createSchemas[type],
      },
      async (input: unknown) =>
        run(`create_${singular}`, () =>
          createEntity(pool, type, input, writeContext()),
        ),
    );
    server.registerTool(
      `update_${singular}`,
      {
        description: `Заменить поля ${type} с expected_revision; связи редактируются на источнике.`,
        inputSchema: updateSchemas[type].safeExtend(idField),
      },
      async ({ id, ...input }: { id: string; expected_revision: number }) =>
        run(`update_${singular}`, () =>
          updateEntity(pool, type, id, input, writeContext()),
        ),
    );
    for (const action of ['archive', 'restore', 'revert'] as const) {
      server.registerTool(
        `${action}_${singular}`,
        {
          description: `${action}: ${type}, expected_revision обязателен.`,
          inputSchema: (action === 'revert'
            ? revertSchema
            : operationSchema
          ).extend(idField),
        },
        async ({ id, ...input }) =>
          run(`${action}_${singular}`, () =>
            operateEntity(pool, type, id, action, input, writeContext()),
          ),
      );
    }
    server.registerTool(
      `list_${singular}_history`,
      {
        description: `История ${type}, включая изменение входящих связей.`,
        inputSchema: historyQuerySchema.extend(idField),
      },
      async ({ id, ...input }) =>
        run(`list_${singular}_history`, () =>
          getEntityHistory(pool, type, id, input),
        ),
    );
  }
  server.registerTool(
    'find_objects_by_external_keys',
    {
      description:
        'Точное совпадение до 100 внешних ключей среди всех объектов, включая архивные. Для каждого ключа — ссылка на объект или null.',
      inputSchema: externalKeysQuerySchema,
    },
    async (input) =>
      run('find_objects_by_external_keys', () =>
        findEntitiesByExternalKeys(pool, input),
      ),
  );
  server.registerTool(
    'search_catalog',
    {
      description:
        'Поиск сразу по всем типам: точный UUID или подстрока в названии, slug, описании, hostname, IP, URL и доменах ссылок или внешних ключах. Возвращает ссылки на объекты; object_type, archive и attention сужают выдачу.',
      inputSchema: catalogSearchSchema,
    },
    async (input) => run('search_catalog', () => searchCatalog(pool, input)),
  );
  server.registerTool(
    'describe_catalog',
    {
      description:
        'Типы каталога: поля, enum, связи, порядок создания и правила желаемого состояния для plan_changes.',
      inputSchema: z.strictObject({}),
    },
    async () => run('describe_catalog', async () => describeCatalog()),
  );
  server.registerTool(
    'plan_changes',
    {
      description:
        'План по желаемому состоянию: objects [{ object_type, slug?, fields }], связи по slug. Возвращает diff по полям, ошибки и plan_id; ничего не записывает. Поля типов — describe_catalog.',
      inputSchema: desiredStateSchema,
    },
    async (input) =>
      run('plan_changes', () => planChanges(pool, input, writeContext())),
  );
  server.registerTool(
    'apply_changes',
    {
      description:
        'Применить подтверждённый план: тот же запрос, что в plan_changes, и его plan_id. Всё одной транзакцией или ничего; при изменении каталога — PLAN_CHANGED с новым планом.',
      inputSchema: applyChangesSchema,
    },
    async (input) =>
      run('apply_changes', () => applyChanges(pool, input, writeContext())),
  );
  server.registerTool(
    'get_service_impact',
    {
      description:
        'Кого потенциально затронет отказ сервиса: зависимые сервисы и продукты, путь, сила и команда. Только Service. Ничего не записывает.',
      inputSchema: z.strictObject({
        object_type: objectTypeSchema,
        ...idField,
      }),
    },
    async ({ object_type, id }) =>
      run('get_service_impact', () => {
        if (object_type !== 'Service')
          throw new DomainError(400, {
            code: 'VALIDATION_ERROR',
            message: 'Влияние в этом срезе считается только для сервиса',
          });
        return getServiceImpact(pool, id);
      }),
  );
  server.registerTool(
    'get_object_relations',
    {
      description:
        'Исходящие и входящие связи объекта, вычисленные ответственные и источник наследования. Без графической визуализации и impact.',
      inputSchema: z.strictObject({
        object_type: objectTypeSchema,
        ...idField,
      }),
    },
    async ({ object_type, id }) =>
      run('get_object_relations', () => getRelations(pool, object_type, id)),
  );
  return server;
}
