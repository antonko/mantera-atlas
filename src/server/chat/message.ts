import { tool } from 'ai';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { ChatMessage, ChatResponse } from '@/chat/contract';
import { requireChatSession } from '@/server/auth/chat-session';
import {
  catalogOperations,
  catalogSearch,
  entityTools,
  executeCatalogOperation,
  requireCatalogAccess,
} from '@/server/domain/catalog-operations';
import {
  entityPaths,
  type ObjectType,
  objectTypeSchema,
} from '@/server/domain/catalog-schema';
import { DomainError } from '@/server/domain/errors';
import { slugSchema } from '@/server/domain/hosting-schema';
import { changeInstructions } from './changes';
import { runChatModel } from './model';
import { prepareChange } from './prepare';
import { chatRedactor } from './privacy';
import { validDraft } from './proposal';

export function chatObjectHref(
  type: ObjectType,
  slug: string,
  environment?: string,
) {
  const path = `${entityPaths[type]}/${slugSchema.parse(slug)}`;
  return type === 'Service' && environment && environment !== 'production'
    ? `${path}?env=${slugSchema.parse(environment)}`
    : path;
}
const readers = catalogOperations.filter(
  (op) =>
    op.access === 'reader' &&
    op.name !== 'plan_changes' &&
    op.name !== 'search_catalog',
);
const readNames = readers.map((op) => op.name);
const descriptions = readers
  .map((op) => {
    const schema = z.toJSONSchema(op.schema, {
      io: 'input',
      unrepresentable: 'any',
    });
    const fields = Object.entries(schema.properties ?? {}).map(
      ([key, rule]) => {
        if (typeof rule !== 'object') return key;
        const values = rule.enum?.join('|') ?? rule.format ?? rule.type ?? '';
        return `${key}${schema.required?.includes(key) ? '' : '?'} (${values})`;
      },
    );
    return `${op.name}: ${op.description} Аргументы: ${fields.join(', ')}`;
  })
  .join('\n');
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export async function answerChatMessage(
  pool: Pool,
  token: string,
  message: ChatMessage,
  clientSignal: AbortSignal,
): Promise<ChatResponse> {
  const deadline = AbortSignal.timeout(60_000);
  const signal = AbortSignal.any([deadline, clientSignal]);
  const start = performance.now();
  const operations: { name: string; total?: number; returned?: number }[] = [];
  const cards = new Map<string, { href: string; label: string }>();
  const redact = chatRedactor(token);
  const identify = async () => {
    signal.throwIfAborted();
    const session = await requireChatSession(pool, token);
    signal.throwIfAborted();
    return session;
  };
  const authorize = async () => {
    requireCatalogAccess(await identify(), 'reader');
  };
  function linkedRow(type: unknown, value: unknown) {
    const row = record(value);
    link(type, row.id, row.name ?? row.slug, row.slug, row.environment);
  }
  let terminal: ChatResponse | undefined;
  let failure: unknown;
  let reason = 'answer';
  function link(
    type: unknown,
    id: unknown,
    name: unknown,
    slug: unknown,
    environment?: unknown,
  ) {
    const parsed = objectTypeSchema.safeParse(type);
    if (
      !parsed.success ||
      !z.uuid().safeParse(id).success ||
      typeof name !== 'string' ||
      !slugSchema.safeParse(slug).success
    )
      return;
    const href = chatObjectHref(
      parsed.data,
      String(slug),
      typeof environment === 'string' ? environment : undefined,
    );
    if (redact(href) === href)
      cards.set(String(id).toLowerCase(), { href, label: redact(name) });
  }
  async function read(name: string, input: unknown) {
    const op =
      name === catalogSearch.name
        ? catalogSearch
        : readers.find((candidate) => candidate.name === name);
    if (!op) throw new Error('UNKNOWN_READ');
    const active = message.context.object;
    const requested = record(input);
    const inScope =
      active?.environment &&
      active.id === requested.id &&
      [
        'get_service',
        'get_product_dependencies',
        'get_service_impact',
      ].includes(name);
    const args = op.schema.parse(
      inScope ? { environment: active.environment, ...requested } : input,
    );
    const trace: { name: string; total?: number; returned?: number } = { name };
    const raw = await executeCatalogOperation<unknown>(
      pool,
      op,
      args,
      async () => {
        const user = requireCatalogAccess(await identify(), 'reader');
        operations.push(trace);
        return user;
      },
    );
    await authorize();
    const item = record(raw);
    const entry = entityTools.find(
      ([, single, plural]) =>
        name === `get_${single}` || name === `list_${plural}`,
    );
    const defaultType =
      entry?.[0] ??
      (['list_hostings', 'get_hosting'].includes(name) ? 'Hosting' : undefined);
    if (defaultType) linkedRow(defaultType, item);
    let facts: unknown = raw;
    if (Array.isArray(item.items)) {
      const items = item.items.slice(0, 50);
      for (const value of items) {
        const row = record(value);
        linkedRow(row.object_type ?? defaultType, row);
        if (name === 'find_objects_by_external_keys')
          linkedRow(record(row.object).object_type, row.object);
      }
      trace.total = typeof item.total === 'number' ? item.total : undefined;
      trace.returned = items.length;
      facts = {
        ...item,
        query: args,
        items,
        returned: items.length,
        incomplete:
          item.items.length > items.length || (trace.total ?? 0) > items.length,
      };
    }
    if (name === 'get_product_dependencies' && Array.isArray(item.nodes)) {
      for (const row of item.nodes) linkedRow(record(row).kind, row);
    }
    if (name === 'get_service_impact' && Array.isArray(item.groups)) {
      linkedRow('Service', item.source);
      for (const group of item.groups) {
        linkedRow('Product', group.product);
        for (const service of group.services) linkedRow('Service', service);
      }
    }
    if (name === 'get_object_relations') {
      trace.total = 0;
      trace.returned = 0;
      const projected = { ...item };
      for (const side of ['incoming', 'outgoing']) {
        const rows = item[side];
        if (!Array.isArray(rows)) continue;
        trace.total += rows.length;
        trace.returned += Math.min(50, rows.length);
        projected[side] = rows.slice(0, 50);
        projected[`${side}_total`] = rows.length;
        projected[`${side}_incomplete`] = rows.length > 50;
        for (const edge of rows.slice(0, 50))
          for (const end of ['source', 'target'])
            link(
              edge[`${end}_type`],
              edge[`${end}_id`],
              edge[`${end}_name`],
              edge[`${end}_slug`],
              end === 'source' ? edge.environment : edge.target_environment,
            );
      }
      const owner = record(record(item.responsibility).owner);
      link('Team', owner.id, owner.name, owner.slug);
      facts = projected;
    }
    let truncated = false;
    const clean = JSON.stringify(facts, (_, value) => {
      if (typeof value !== 'string') return value;
      const safe = redact(value);
      if (safe.length <= 4000) return safe;
      truncated = true;
      return safe.slice(0, 4000);
    });
    if (clean.length > 48000)
      return {
        incomplete: true,
        total: trace.total,
        returned: 0,
        message: 'Результат слишком велик. Уточни фильтр или уменьши страницу.',
      };
    const projected = JSON.parse(clean);
    return truncated
      ? {
          result: projected,
          incomplete: true,
          message: 'Длинные текстовые поля сокращены.',
        }
      : projected;
  }
  async function catalog(name: string, args: unknown) {
    try {
      return await read(name, args);
    } catch (error) {
      failure = error;
      throw error;
    }
  }
  function selectedCards(ids: string[]) {
    const selected = Array.from(
      new Set(ids.map((id) => id.toLowerCase())),
    ).flatMap((id) => {
      const card = cards.get(id);
      return card ? [card] : [];
    });
    const seen = new Set<string>();
    const duplicate = new Set<string>();
    for (const { label } of selected) {
      if (seen.has(label)) duplicate.add(label);
      seen.add(label);
    }
    return selected.map((item) =>
      duplicate.has(item.label)
        ? { ...item, label: `${item.label} (${item.href.split('/').at(-1)})` }
        : item,
    );
  }
  const cardIds = z.array(z.uuid()).max(50);
  const text = redact(message.text);
  const tools = {
    search_catalog: tool({
      description: catalogSearch.description,
      inputSchema: catalogSearch.schema,
      strict: false,
      execute: async (input) => catalog('search_catalog', input),
    }),
    read_catalog: tool({
      description:
        'Выполнить разрешённое чтение каталога. Список операций и аргументы даны в инструкциях.',
      inputSchema: z.object({
        operation: z.enum(readNames),
        arguments: z.string().describe('Объект аргументов в JSON'),
      }),
      execute: async (input) =>
        catalog(input.operation, JSON.parse(input.arguments)),
    }),
    answer_with_cards: tool({
      description:
        'Завершить ответ с карточками объектов, выбранных из чтений этого сообщения.',
      inputSchema: z.object({
        text: z.string().trim().min(1),
        object_ids: cardIds.min(1),
      }),
      execute: async ({ text, object_ids }) => {
        await authorize();
        operations.push({ name: 'answer_with_cards' });
        terminal = { kind: 'answer', text, links: selectedCards(object_ids) };
        return 'ok';
      },
    }),
    clarify: tool({
      description:
        'Уточнить цель или недостающие сведения. Передай UUID вариантов, если пользователю нужно выбрать объект.',
      inputSchema: z.object({
        question: z.string().min(1).max(1000),
        object_ids: cardIds.optional(),
      }),
      execute: async ({ question, object_ids }) => {
        await authorize();
        operations.push({ name: 'clarify' });
        terminal = {
          kind: 'clarification',
          text: redact(question),
          links: selectedCards(object_ids ?? []),
        };
        return 'ok';
      },
    }),
    prepare_change: tool({
      description: changeInstructions,
      inputSchema: z.object({
        candidate: z.string().describe('JSON параметров правки'),
      }),
      execute: async ({ candidate }) => {
        try {
          await authorize();
          operations.push({ name: 'prepare_change' });
          let parameters: unknown;
          try {
            parameters = JSON.parse(candidate);
          } catch {
            return 'Передай корректный JSON параметров подготовки.';
          }
          terminal = await prepareChange(
            pool,
            token,
            message,
            parameters,
            signal,
            (name) => operations.push({ name }),
          );
          return terminal
            ? 'ok'
            : 'Неподдерживаемые параметры подготовки. Проверь схему инструмента, исправь вызов или объясни ограничение пользователю.';
        } catch (error) {
          failure = error;
          throw error;
        }
      },
    }),
    choose_one: tool({
      description:
        'При нескольких одновременных вызовах выбрать один на следующем шаге.',
      inputSchema: z.object({}),
      execute: async () =>
        'Выбери один инструмент. Ни один из предложенных вызовов не выполнен.',
    }),
  };
  let abort: () => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  const partial = (why: string) => ({
    kind: 'read_error' as const,
    text: `${why} ${
      cards.size
        ? `Найдены объекты: ${Array.from(cards.values())
            .map((x) => x.label)
            .join(', ')}. `
        : ''
    }Уточни запрос или повтори чтение.`,
  });
  try {
    signal.throwIfAborted();
    const result = await Promise.race([
      stopped,
      runChatModel(
        JSON.stringify({
          text,
          history: message.history.map((turn) => ({
            ...turn,
            text: redact(turn.text),
          })),
          page: message.context,
          ...(message.draft &&
            validDraft(token, message.draft) && {
              draft: {
                action: message.draft.action,
                type: message.draft.type,
                fields: message.draft.fields,
                missing: message.draft.missing,
              },
            }),
        }),
        tools,
        descriptions,
        signal,
        authorize,
        () => !!terminal || !!failure,
      ),
    ]);
    if (failure) throw failure;
    await authorize();
    if (terminal) {
      if (terminal.kind === 'proposal')
        requireCatalogAccess(await identify(), 'editor');
      if ('text' in terminal) terminal.text = redact(terminal.text);
      reason = terminal.kind;
      return terminal;
    }
    if (result.limited) {
      reason = 'step_limit';
      return partial('Достигнут предел в 12 шагов. Ответ неполный.');
    }
    if (!result.text.trim()) throw new Error('EMPTY_MODEL_RESPONSE');
    return { kind: 'answer', text: redact(result.text), links: [] };
  } catch (error) {
    if (clientSignal.aborted) {
      reason = 'cancelled';
      throw error;
    }
    if (deadline.aborted) {
      reason = 'deadline';
      return partial('Истекло время ожидания. Ответ неполный.');
    }
    if (error instanceof DomainError && [401, 403].includes(error.status)) {
      reason = 'refused';
      throw error;
    }
    if (failure) {
      reason = 'read_error';
      return partial('Не удалось завершить чтение каталога.');
    }
    reason = 'model_unavailable';
    return {
      kind: 'model_unavailable',
      text: cards.size
        ? partial('Ответ модели прервался.').text
        : 'Модель чата недоступна. Попробуй позже.',
    };
  } finally {
    signal.removeEventListener('abort', abort);
    if (
      process.env.APP_ENV === 'development' &&
      process.env.ATLAS_CHAT_DEBUG === '1'
    )
      console.info(
        'ATLAS_CHAT',
        JSON.stringify({
          id: message.id,
          duration_ms: Math.round(performance.now() - start),
          operations,
          reason,
        }),
      );
  }
}
