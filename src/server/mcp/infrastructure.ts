import { McpServer } from '@modelcontextprotocol/server';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { McpPrincipal } from '@/server/auth/mcp';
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
  applyChanges,
  applyChangesSchema,
  describeCatalog,
  desiredStateSchema,
  planChanges,
} from '@/server/domain/desired-state';
import { DomainError, reportPublicError } from '@/server/domain/errors';
import {
  changesQuerySchema,
  createHostingSchema,
  externalKeysQuerySchema,
  historyQuerySchema,
  operationSchema,
  revertSchema,
  updateHostingSchema,
  uuidSchema,
} from '@/server/domain/hosting-schema';
import {
  createHosting,
  getHosting,
  getHostingHistory,
  listChanges,
  listHostings,
  operateHosting,
  updateHosting,
} from '@/server/domain/hostings';
import { getServiceImpact } from '@/server/domain/service-impact';

const idField = { id: uuidSchema };
const entityTools = [
  ['Team', 'team', 'teams'],
  ['Organization', 'organization', 'organizations'],
  ['Product', 'product', 'products'],
  ['Service', 'service', 'services'],
  ['Host', 'host', 'hosts'],
  ['Repository', 'repository', 'repositories'],
  ['KubernetesCluster', 'kubernetes_cluster', 'kubernetes_clusters'],
  ['DataResource', 'data_resource', 'data_resources'],
  ['ExternalSystem', 'external_system', 'external_systems'],
] as const;
export const toolAccess: Record<string, 'reader' | 'editor'> = {
  list_hostings: 'reader',
  get_hosting: 'reader',
  list_hosting_history: 'reader',
  list_changes: 'reader',
  find_objects_by_external_keys: 'reader',
  search_catalog: 'reader',
  describe_catalog: 'reader',
  plan_changes: 'reader',
  get_service_impact: 'reader',
  get_object_relations: 'reader',
  create_hosting: 'editor',
  update_hosting: 'editor',
  archive_hosting: 'editor',
  restore_hosting: 'editor',
  revert_hosting: 'editor',
  apply_changes: 'editor',
  ...Object.fromEntries(
    entityTools.flatMap(([, singular, plural]) => [
      [`list_${plural}`, 'reader'],
      [`get_${singular}`, 'reader'],
      [`list_${singular}_history`, 'reader'],
      ...['create', 'update', 'archive', 'restore', 'revert'].map((verb) => [
        `${verb}_${singular}`,
        'editor',
      ]),
    ]),
  ),
};

export function createInfrastructureServer(
  pool: Pool,
  principal: McpPrincipal,
) {
  const server = new McpServer({ name: 'atlas', version: '0.2.0' });
  const writeContext = () => ({
    origin: 'mcp' as const,
    actor_user_id: principal.id,
    actor_label: principal.display_name,
  });
  const run = async (name: string, operation: () => Promise<unknown>) => {
    try {
      if (
        !Object.hasOwn(toolAccess, name) ||
        (toolAccess[name] === 'editor' && principal.access_level !== 'editor')
      )
        throw new DomainError(403, {
          code: 'FORBIDDEN',
          message: 'Для изменения требуется право записи.',
        });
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
  };

  server.registerTool(
    'list_hostings',
    {
      description:
        'Список площадок с поиском q (название, провайдер, ID, домены ссылок, внешние ключи), фильтрами archive и attention и пагинацией.',
      inputSchema: entityQuerySchemas.Hosting,
    },
    async (query) => run('list_hostings', () => listHostings(pool, query)),
  );
  server.registerTool(
    'get_hosting',
    {
      description: 'Карточка площадки по UUID.',
      inputSchema: z.strictObject(idField),
    },
    async ({ id }) => run('get_hosting', () => getHosting(pool, id)),
  );
  server.registerTool(
    'create_hosting',
    {
      description:
        'Создать площадку. Повтор занятого slug не создаёт второй объект.',
      inputSchema: createHostingSchema,
    },
    async (input) =>
      run('create_hosting', () => createHosting(pool, input, writeContext())),
  );
  server.registerTool(
    'update_hosting',
    {
      description:
        'Заменить поля площадки. Нужна актуальная expected_revision.',
      inputSchema: updateHostingSchema.extend(idField),
    },
    async ({ id, ...input }) =>
      run('update_hosting', () =>
        updateHosting(pool, id, input, writeContext()),
      ),
  );
  server.registerTool(
    'archive_hosting',
    {
      description: 'Архивировать площадку.',
      inputSchema: operationSchema.extend(idField),
    },
    async ({ id, ...input }) =>
      run('archive_hosting', () =>
        operateHosting(pool, id, 'archive', input, writeContext()),
      ),
  );
  server.registerTool(
    'restore_hosting',
    {
      description: 'Вернуть площадку из архива.',
      inputSchema: operationSchema.extend(idField),
    },
    async ({ id, ...input }) =>
      run('restore_hosting', () =>
        operateHosting(pool, id, 'restore', input, writeContext()),
      ),
  );
  server.registerTool(
    'revert_hosting',
    {
      description: 'Откатить площадку к прежней ревизии новым событием.',
      inputSchema: revertSchema.extend(idField),
    },
    async ({ id, ...input }) =>
      run('revert_hosting', () =>
        operateHosting(pool, id, 'revert', input, writeContext()),
      ),
  );
  server.registerTool(
    'list_hosting_history',
    {
      description: 'История площадки.',
      inputSchema: historyQuerySchema.extend(idField),
    },
    async ({ id, ...query }) =>
      run('list_hosting_history', () => getHostingHistory(pool, id, query)),
  );
  server.registerTool(
    'list_changes',
    {
      description: 'Общий журнал объектов каталога.',
      inputSchema: changesQuerySchema,
    },
    async (query) => run('list_changes', () => listChanges(pool, query)),
  );
  for (const [type, singular, plural] of entityTools) {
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
