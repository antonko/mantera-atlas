import type { Pool } from 'pg';
import type { ChatMessage, ChatResponse } from '@/chat/contract';
import { readSession } from '@/server/db/auth';
import {
  catalogSearch,
  entityCard,
  entityTools,
  executeCatalogOperation,
  hostingCard,
  objectHistory,
  objectList,
  objectRelations,
  requireCatalogAccess,
  serviceImpact,
} from '@/server/domain/catalog-operations';
import { entityPaths, type ObjectType } from '@/server/domain/catalog-schema';
import { DomainError } from '@/server/domain/errors';
import { slugSchema } from '@/server/domain/hosting-schema';
import { chatModel, ModelUnavailable } from './model';
import { chatRedactor } from './privacy';

export function chatObjectHref(type: ObjectType, slug: string) {
  return `${entityPaths[type]}/${slugSchema.parse(slug)}`;
}

export async function answerChatMessage(
  pool: Pool,
  token: string,
  message: ChatMessage,
  stream?: { signal: AbortSignal; preview: (text: string) => void },
): Promise<ChatResponse> {
  const redact = chatRedactor(token);
  const identify = () => readSession(pool, token);
  const text = redact(message.text);
  try {
    const model = chatModel();
    const target = await model.select(text, stream?.signal);
    const link = (type: ObjectType, slug: string, name: string) => {
      const href = chatObjectHref(type, slug);
      return redact(href) === href ? [{ label: redact(name), href }] : [];
    };
    const quote = text.match(
      /(?:за|об|про|сервис|продукт|объект)\s+[«“"]([^»”"]+)[»”"]/iu,
    )?.[1];
    async function explain(
      facts: unknown,
      links: { label: string; href: string }[],
    ): Promise<ChatResponse> {
      let previous = '';
      const answer = await model.answer(
        JSON.stringify(
          {
            text,
            facts,
            history: message.history.slice(-4),
          },
          (_, value: unknown) =>
            typeof value === 'string' ? redact(value) : value,
        ),
        stream && {
          signal: stream.signal,
          async preview(raw) {
            const safe = redact.preview(raw);
            if (safe === previous) return;
            requireCatalogAccess(await identify(), 'reader');
            stream.signal.throwIfAborted();
            stream.preview(safe);
            previous = safe;
          },
        },
      );
      requireCatalogAccess(await identify(), 'reader');
      return {
        kind: 'answer',
        text: redact(answer || 'Данных для ответа недостаточно.'),
        links,
      };
    }

    if (target?.target === 'list' && target.type) {
      const type = target.type;
      const result = await executeCatalogOperation(
        pool,
        objectList(type),
        { page_size: 10 },
        identify,
      );
      return explain(
        {
          type,
          total: result.total,
          items: result.items.map((item) => item.name),
        },
        result.items.flatMap((item) => link(type, item.slug, item.name)),
      );
    }
    let object = message.context.object;
    const query =
      quote ||
      (target?.target === 'search' &&
      target.query &&
      text
        .toLocaleLowerCase('ru')
        .includes(target.query.toLocaleLowerCase('ru'))
        ? target.query
        : undefined);
    if (query && query.length <= 200) {
      const result = await executeCatalogOperation(
        pool,
        catalogSearch,
        {
          q: query,
          archive: 'all',
          object_type: target?.type,
          page_size: 10,
        },
        identify,
      );
      const exact = result.items.filter(({ name, slug, id }) =>
        [name, slug, id].some(
          (value) => value.toLowerCase() === query.toLowerCase(),
        ),
      );
      const candidates = exact.length ? exact : result.items;
      if (result.total > result.items.length || candidates.length !== 1) {
        return {
          kind: 'clarification',
          text: candidates.length
            ? 'Найдено несколько объектов. Укажите точный slug или UUID.'
            : 'Подходящих объектов не найдено. Уточните название или UUID.',
          links: candidates.flatMap((item) =>
            link(item.object_type, item.slug, item.name),
          ),
        };
      }
      const [item] = candidates;
      object = { type: item.object_type, id: item.id };
    } else if (
      target?.target !== 'context' ||
      !object ||
      entityPaths[object.type] !== message.context.section
    ) {
      return {
        kind: 'clarification',
        text: 'Укажите название или UUID объекта либо откройте его карточку.',
      };
    }
    const { type, id } = object;
    const operation = entityTools.find(([candidate]) => candidate === type);
    const card = operation
      ? await executeCatalogOperation(
          pool,
          entityCard(operation),
          { id },
          identify,
        )
      : await executeCatalogOperation(pool, hostingCard, { id }, identify);
    const related = await executeCatalogOperation(
      pool,
      objectRelations,
      {
        object_type: type,
        id,
      },
      identify,
    );
    const { owner, inherited_from } = related.responsibility;
    const links = [
      ...link(type, card.slug, card.name),
      ...(owner ? link('Team', owner.slug, owner.name) : []),
      ...(inherited_from
        ? link(
            inherited_from.object_type,
            inherited_from.slug,
            inherited_from.name,
          )
        : []),
    ];
    if (target?.topic === 'history') {
      const history = await executeCatalogOperation(
        pool,
        objectHistory(type),
        { id, limit: 8 },
        identify,
      );
      return explain(
        {
          name: card.name,
          events: history.items.map((event) => ({
            action: event.action,
            author: event.actor_label,
            occurred_at: event.occurred_at,
            origin: event.origin,
            fields: event.changed_fields,
            revision: event.revision,
          })),
        },
        links,
      );
    }
    if (target?.topic === 'impact') {
      if (type !== 'Service')
        return {
          kind: 'clarification',
          text: 'Расчёт влияния доступен для сервисов.',
        };
      const impact = await executeCatalogOperation(
        pool,
        serviceImpact,
        { object_type: type, id },
        identify,
      );
      return explain(
        {
          source: impact.source.name,
          groups: impact.groups.slice(0, 8).map((group) => ({
            product: group.product?.name,
            services: group.services.slice(0, 8).map((service) => ({
              name: service.name,
              strength: service.strength,
              team: service.team?.name,
            })),
          })),
        },
        links,
      );
    }
    if (target?.topic === 'owner') {
      const ownerText = owner
        ? `За «${card.name}» отвечает команда «${owner.name}».`
        : `Для «${card.name}» ответственная команда не указана.`;
      const source = inherited_from
        ? ` Команда унаследована от «${inherited_from.name}».`
        : '';
      return {
        kind: 'answer',
        links,
        text: redact(
          ownerText + source + (card.archived_at ? ' Объект в архиве.' : ''),
        ),
      };
    }

    const facts = {
      object: {
        name: card.name,
        type,
        archived: !!card.archived_at,
        needs_attention: card.needs_attention,
        attention_note: card.attention_note,
      },
      responsibility: { owner: owner?.name, source: inherited_from?.name },
      incoming: related.incoming
        .slice(0, 15)
        .map((edge) => [edge.relation_type, edge.source_name]),
      outgoing: related.outgoing
        .slice(0, 15)
        .map((edge) => [edge.relation_type, edge.target_name]),
    };
    return await explain(facts, links);
  } catch (error) {
    if (stream?.signal.aborted) throw error;
    if (
      error instanceof DomainError &&
      (error.status === 401 || error.status === 403)
    )
      throw error;
    if (error instanceof ModelUnavailable)
      return {
        kind: 'model_unavailable',
        text: 'Модель чата недоступна. Попробуйте позже.',
      };
    if (error instanceof DomainError && error.status === 404)
      return {
        kind: 'clarification',
        text: 'Объект недоступен. Укажите другую карточку.',
      };
    console.error('CHAT_CATALOG_READ_FAILED');
    return {
      kind: 'read_error',
      text: 'Не удалось прочитать каталог. Повторите вопрос.',
    };
  }
}
