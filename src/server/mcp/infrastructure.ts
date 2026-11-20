import { McpServer } from '@modelcontextprotocol/server';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  createEntity,
  findEntityByExternalKey,
  getEntity,
  getEntityHistory,
  getRelations,
  listEntities,
  operateEntity,
  updateEntity,
} from '@/server/domain/catalog';
import {
  createSchemas,
  entityQuerySchemas,
  objectTypeSchema,
  updateSchemas,
} from '@/server/domain/catalog-schema';
import {
  changesQuerySchema,
  createAccountSchema,
  externalKeySchema,
  historyQuerySchema,
  listQuerySchema,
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
import { DomainError, publicError } from '@/server/domain/errors';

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

async function run(operation: () => Promise<unknown>) {
  try {
    return {
      content: [
        { type: 'text' as const, text: JSON.stringify(await operation()) },
      ],
    };
  } catch (error) {
    const failure = publicError(error);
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
  const server = new McpServer({ name: 'atlas', version: '0.1.0' });
  const writeContext = () => ({
    origin: 'mcp' as const,
    actor_label: agentName(agentHeader),
  });

  server.registerTool(
    'list_cloud_accounts',
    {
      description:
        'Список облачных аккаунтов, включая архивные. Только page и page_size.',
      inputSchema: listQuerySchema,
    },
    async (query) => run(() => listCloudAccounts(pool, query)),
  );
  server.registerTool(
    'get_cloud_account',
    {
      description: 'Карточка облачного аккаунта по UUID.',
      inputSchema: z.strictObject(idField),
    },
    async ({ id }) => run(() => getCloudAccount(pool, id)),
  );
  server.registerTool(
    'create_cloud_account',
    {
      description:
        'Создать облачный аккаунт. Повтор занятого slug не создаёт второй объект.',
      inputSchema: createAccountSchema,
    },
    async (input) => run(() => createCloudAccount(pool, input, writeContext())),
  );
  server.registerTool(
    'update_cloud_account',
    {
      description:
        'Заменить поля облачного аккаунта. Нужна актуальная expected_revision.',
      inputSchema: updateAccountSchema.extend(idField),
    },
    async ({ id, ...input }) =>
      run(() => updateCloudAccount(pool, id, input, writeContext())),
  );
  server.registerTool(
    'archive_cloud_account',
    {
      description: 'Архивировать облачный аккаунт, не удаляя его.',
      inputSchema: operationSchema.extend(idField),
    },
    async ({ id, ...input }) =>
      run(() =>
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
      run(() =>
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
      run(() => operateCloudAccount(pool, id, 'revert', input, writeContext())),
  );
  server.registerTool(
    'list_cloud_account_history',
    {
      description: 'История одного облачного аккаунта.',
      inputSchema: historyQuerySchema.extend(idField),
    },
    async ({ id, ...query }) =>
      run(() => getCloudAccountHistory(pool, id, query)),
  );
  server.registerTool(
    'list_changes',
    {
      description:
        'Общий журнал объектов каталога. origin=api допустим только для уже записанных событий.',
      inputSchema: changesQuerySchema,
    },
    async (query) => run(() => listChanges(pool, query)),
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
      async (input: unknown) => run(() => listEntities(pool, type, input)),
    );
    server.registerTool(
      `get_${singular}`,
      {
        description: `Прочитать ${type} по UUID.`,
        inputSchema: z.strictObject(idField),
      },
      async ({ id }) => run(() => getEntity(pool, type, id)),
    );
    server.registerTool(
      `create_${singular}`,
      {
        description: `Создать ${type}. Повтор slug или внешнего ключа возвращает конфликт.`,
        inputSchema: createSchemas[type],
      },
      async (input: unknown) =>
        run(() => createEntity(pool, type, input, writeContext())),
    );
    server.registerTool(
      `update_${singular}`,
      {
        description: `Заменить поля ${type} с expected_revision; связи редактируются на источнике.`,
        inputSchema: updateSchemas[type].safeExtend(idField),
      },
      async ({ id, ...input }: { id: string; expected_revision: number }) =>
        run(() => updateEntity(pool, type, id, input, writeContext())),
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
          run(() =>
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
        run(() => getEntityHistory(pool, type, id, input)),
    );
  }
  server.registerTool(
    'find_object_by_external_key',
    {
      description:
        'Точное совпадение внешнего ключа среди всех объектов, включая архивные. Возвращает ссылку на объект или null.',
      inputSchema: z.strictObject({ key: externalKeySchema }),
    },
    async ({ key }) => run(() => findEntityByExternalKey(pool, key)),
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
      run(() => getRelations(pool, object_type, id)),
  );
  return server;
}
