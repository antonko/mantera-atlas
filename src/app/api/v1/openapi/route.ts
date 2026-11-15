import { z } from 'zod';
import {
  accountListSchema,
  accountSchema,
  changesQuerySchema,
  createAccountSchema,
  errorSchema,
  historyListSchema,
  historyQuerySchema,
  listQuerySchema,
  operationSchema,
  revertSchema,
  updateAccountSchema,
} from '@/server/domain/cloud-account-schema';

const schemas = {
  CloudAccount: accountSchema,
  AccountList: accountListSchema,
  HistoryList: historyListSchema,
  Error: errorSchema,
};
const inputSchemas = {
  CreateAccount: createAccountSchema,
  UpdateAccount: updateAccountSchema.partial({ expected_revision: true }),
  Operation: operationSchema.partial({ expected_revision: true }),
  Revert: revertSchema.partial({ expected_revision: true }),
  ListQuery: listQuerySchema,
  HistoryQuery: historyQuerySchema,
  ChangesQuery: changesQuerySchema,
};
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const content = (name: string) => ({
  'application/json': { schema: ref(name) },
});
function queryParameters(schema: z.ZodType) {
  const jsonSchema = z.toJSONSchema(schema, { io: 'input' });
  return Object.entries(jsonSchema.properties ?? {}).map(([name, schema]) => ({
    in: 'query',
    name,
    required: false,
    schema,
  }));
}
function operation(
  summary: string,
  response: string,
  body?: string,
  created = false,
) {
  return {
    summary,
    ...(body
      ? {
          requestBody: { required: true, content: content(body) },
          parameters: created
            ? []
            : [
                {
                  in: 'header',
                  name: 'If-Match',
                  required: false,
                  schema: { type: 'string', pattern: '^"[1-9][0-9]*"$' },
                  description:
                    'Сильный ETag. Альтернатива expected_revision; при указании обоих они должны совпадать.',
                },
              ],
        }
      : {}),
    responses: {
      [created ? '201' : '200']: {
        description: 'Успешно',
        content: content(response),
        ...(response === 'CloudAccount'
          ? {
              headers: {
                ETag: {
                  schema: { type: 'string' },
                  description: 'Текущая ревизия в кавычках',
                },
                ...(created
                  ? { Location: { schema: { type: 'string' } } }
                  : {}),
              },
            }
          : {}),
      },
      ...Object.fromEntries(
        [400, 404, 409, 428, 503].map((status) => [
          status,
          {
            description: (
              {
                400: 'Некорректные данные',
                404: 'Не найдено',
                409: 'Конфликт slug, привязки или ревизии',
                428: 'Требуется ревизия',
                503: 'Сервис недоступен',
              } as Record<number, string>
            )[status],
            content: content('Error'),
          },
        ]),
      ),
    },
  };
}
export function GET() {
  const withId = [
    {
      in: 'path',
      name: 'id',
      required: true,
      schema: { type: 'string', format: 'uuid' },
    },
  ];
  return Response.json({
    openapi: '3.1.0',
    info: {
      title: 'Atlas CloudAccount API',
      version: '2.0.0',
      description:
        'Открытый режим P0. PUT — полная замена полей. expected_revision обязателен в теле либо передаётся через If-Match. Внешние привязки заменяются целиком; kind проверяется по system, scope Kubernetes — кластер/namespace, Argo CD — имя инстанса. URL только http/https без credentials. DELETE не поддерживается.',
    },
    servers: [{ url: '/api/v1' }],
    paths: {
      '/cloud-accounts': {
        get: {
          ...operation(
            'Все аккаунты, включая архивные; только пагинация',
            'AccountList',
          ),
          parameters: queryParameters(listQuerySchema),
        },
        post: operation(
          'Создать аккаунт',
          'CloudAccount',
          'CreateAccount',
          true,
        ),
      },
      '/cloud-accounts/{id}': {
        parameters: withId,
        get: operation('Прочитать аккаунт', 'CloudAccount'),
        put: operation(
          'Заменить редактируемые поля',
          'CloudAccount',
          'UpdateAccount',
        ),
      },
      ...Object.fromEntries(
        ['archive', 'restore', 'revert'].map((action) => [
          `/cloud-accounts/{id}/${action}`,
          {
            parameters: withId,
            post: operation(
              (
                {
                  archive: 'Архивировать',
                  restore: 'Вернуть из архива',
                  revert: 'Откатить к версии',
                } as Record<string, string>
              )[action],
              'CloudAccount',
              action === 'revert' ? 'Revert' : 'Operation',
            ),
          },
        ]),
      ),
      '/cloud-accounts/{id}/history': {
        parameters: withId,
        get: {
          ...operation('История аккаунта', 'HistoryList'),
          parameters: queryParameters(historyQuerySchema),
        },
      },
      '/changes': {
        get: {
          ...operation('Общий журнал', 'HistoryList'),
          parameters: queryParameters(changesQuerySchema),
        },
      },
      '/openapi': {
        get: {
          summary: 'Описание API',
          responses: { 200: { description: 'OpenAPI 3.1' } },
        },
      },
    },
    components: {
      schemas: {
        ...Object.fromEntries(
          Object.entries(schemas).map(([name, schema]) => [
            name,
            z.toJSONSchema(schema, { io: 'output' }),
          ]),
        ),
        ...Object.fromEntries(
          Object.entries(inputSchemas).map(([name, schema]) => [
            name,
            z.toJSONSchema(schema, { io: 'input' }),
          ]),
        ),
      },
    },
  });
}
