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
  productDependencies,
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

const lower = (value: string) => value.toLocaleLowerCase('ru');

function literalIn(text: string, phrase: string) {
  const words = (value: string) =>
    ` ${lower(value)
      .replace(/[^\p{L}\p{N}-]+/gu, ' ')
      .trim()} `;
  return !!phrase.trim() && words(text).includes(words(phrase));
}

type CatalogRead<R> = Parameters<typeof executeCatalogOperation<R>>[1] & {
  name: string;
};

const totalFound = ({ total }: { total: number }) => ({ total });

export async function answerChatMessage(
  pool: Pool,
  token: string,
  message: ChatMessage,
  stream?: { signal: AbortSignal; preview: (text: string) => void },
): Promise<ChatResponse> {
  const redact = chatRedactor(token);
  const identify = () => readSession(pool, token);
  const text = redact(message.text);
  const context = message.context.object;
  const opened =
    context && entityPaths[context.type] === message.context.section
      ? context
      : undefined;
  const history = message.history.map(({ role, text }) => ({
    role,
    text: redact(text),
  }));
  const priorMentions = (phrase: string) =>
    history.some(({ text }) => literalIn(text, phrase));
  const trace =
    process.env.APP_ENV === 'development' &&
    process.env.ATLAS_CHAT_DEBUG === '1'
      ? { startedAt: performance.now(), steps: [] as object[] }
      : undefined;
  async function read<R>(
    operation: CatalogRead<R>,
    input: unknown,
    summarize?: (result: R) => {
      total?: number;
      incoming?: number;
      outgoing?: number;
    },
  ) {
    if (!trace)
      return executeCatalogOperation(pool, operation, input, identify);
    const startedAt = performance.now();
    try {
      const result = await executeCatalogOperation(
        pool,
        operation,
        input,
        identify,
      );
      trace.steps.push({
        stage: 'catalog',
        operation: operation.name,
        ...summarize?.(result),
        duration_ms: Math.round(performance.now() - startedAt),
      });
      return result;
    } catch (error) {
      trace.steps.push({
        stage: 'catalog',
        operation: operation.name,
        duration_ms: Math.round(performance.now() - startedAt),
        failed: true,
      });
      throw error;
    }
  }
  try {
    const model = chatModel();
    const selectionStartedAt = trace && performance.now();
    const target = await model.select(
      JSON.stringify({
        text,
        history,
        page: { section: message.context.section, type: opened?.type },
      }),
      stream?.signal,
    );
    if (trace && selectionStartedAt !== undefined)
      trace.steps.push({
        stage: 'selection',
        target: target?.target ?? 'invalid',
        topic: target?.topic,
        type: target?.type,
        data_kind: target?.dataKind,
        placement: target?.placement,
        archive: target?.archive,
        duration_ms: Math.round(performance.now() - selectionStartedAt),
      });
    const link = (type: ObjectType, slug: string, name: string) => {
      const href = chatObjectHref(type, slug);
      return redact(href) === href ? [{ label: redact(name), href }] : [];
    };
    const quote = text.match(
      /(?:за|об|про|сервис|продукт|объект)\s+[«“"]([^»”"]+)[»”"]/iu,
    )?.[1];
    function answer(
      text: string,
      links: { label: string; href: string }[] = [],
    ): ChatResponse {
      const uniqueLinks = [
        ...new Map(links.map((item) => [item.href, item])).values(),
      ];
      trace?.steps.push({
        stage: 'answer',
        source: 'server',
        links: uniqueLinks.length,
      });
      return {
        kind: 'answer',
        text: redact(text),
        links: uniqueLinks,
      };
    }
    async function explain(
      facts: unknown,
      links: { label: string; href: string }[],
      mode: 'catalog' | 'conversation' | 'infrastructure' = 'catalog',
    ): Promise<ChatResponse> {
      let previous = '';
      const answer = await model.answer(
        JSON.stringify(
          {
            text,
            facts,
            history,
          },
          (_, value: unknown) =>
            typeof value === 'string' ? redact(value) : value,
        ),
        mode,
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
      const reply = redact(answer || 'Данных для ответа недостаточно.');
      const shownLinks = links.filter(({ label }) => literalIn(reply, label));
      trace?.steps.push({
        stage: 'answer',
        source: 'model',
        mode,
        links: shownLinks.length,
      });
      return {
        kind: 'answer',
        text: reply,
        links: shownLinks,
      };
    }

    if (
      target?.target === 'conversation' ||
      target?.target === 'infrastructure'
    )
      return await explain(undefined, [], target.target);
    if (target?.target === 'out_of_scope')
      return answer(
        'Я отвечаю про Atlas и ИТ-инфраструктуру. Спроси меня о чём-нибудь из этого.',
      );

    if (target?.target === 'list' && target.type) {
      const type = target.type;
      const placement = type === 'Service' ? target.placement : undefined;
      const kind = type === 'DataResource' ? target.dataKind : undefined;
      const filters = {
        ...(placement && { placement }),
        ...(kind && { kind }),
        archive: target.archive ?? (placement ? 'active' : 'all'),
        page_size: target.topic === 'count' ? 1 : placement ? 100 : 10,
      };
      const operation = objectList(type);
      const result = await read(operation, filters, totalFound);
      if (target.topic === 'count')
        return answer(
          kind === 'postgres'
            ? `Ресурсов PostgreSQL в каталоге: ${result.total}.`
            : `Найдено объектов: ${result.total}.`,
        );
      if (placement) {
        const items = [...result.items];
        for (
          let page = 2;
          (page - 1) * result.page_size < result.total;
          page++
        ) {
          const next = await read(operation, { ...filters, page });
          items.push(...next.items);
        }
        return answer(
          items.length
            ? `Сервисы в Kubernetes (${items.length})\n${items.map(({ name }) => `• ${name}`).join('\n')}`
            : 'В каталоге нет сервисов с таким размещением в Kubernetes.',
          items.flatMap((item) => link(type, item.slug, item.name)),
        );
      }
      return await explain(
        {
          type,
          total: result.total,
          items: result.items.map((item) => item.name),
        },
        result.items.flatMap((item) => link(type, item.slug, item.name)),
      );
    }
    async function search(query: string, type?: ObjectType, exact = false) {
      return read(
        catalogSearch,
        { q: query, object_type: type, exact, page_size: 10 },
        totalFound,
      );
    }
    function choose(
      candidates: { name: string; slug: string; object_type: ObjectType }[],
    ): ChatResponse {
      trace?.steps.push({
        stage: 'clarification',
        candidates: candidates.length,
      });
      return {
        kind: 'clarification',
        text: candidates.length
          ? redact(
              `Какой объект ты имеешь в виду? ${candidates.map(({ name }) => `«${name}»`).join(', ')}. Выбери карточку или укажи точный slug.`,
            )
          : 'Подходящих объектов нет. Уточни название или UUID.',
        links: candidates.flatMap((item) =>
          link(item.object_type, item.slug, item.name),
        ),
      };
    }
    let object = target?.target === 'context' ? opened : undefined;
    const query =
      quote ||
      (target?.query &&
      (target.target === 'prior'
        ? priorMentions(target.query)
        : literalIn(text, target.query))
        ? target.query
        : undefined);
    if (query && query.length <= 200) {
      const product = target?.target === 'member' && target.product;
      let productId =
        target?.target === 'member' && opened?.type === 'Product'
          ? opened.id
          : undefined;
      if (product && (literalIn(text, product) || priorMentions(product))) {
        const products = await search(product, 'Product', true);
        if (products.total !== 1) return choose(products.items);
        productId = products.items[0].id;
      }
      if (productId) {
        const { nodes } = await read(productDependencies, { id: productId });
        const members = nodes.filter(
          (node) => node.member && node.kind === 'Service',
        );
        const exact = members.filter((node) =>
          [node.id, node.slug, node.name].some(
            (value) => lower(value) === lower(query),
          ),
        );
        const candidates = exact.length
          ? exact
          : members.filter(
              (node) =>
                literalIn(node.name, query) ||
                node.slug.split('-').includes(lower(query)),
            );
        if (candidates.length !== 1)
          return choose(
            candidates.map((node) => ({ ...node, object_type: 'Service' })),
          );
        object = { type: 'Service', id: candidates[0].id };
      } else {
        const type = target?.target === 'member' ? 'Service' : target?.type;
        const exact = await search(query, type, true);
        const result = exact.total ? exact : await search(query, type);
        if (result.total !== 1) return choose(result.items);
        const [item] = result.items;
        object = { type: item.object_type, id: item.id };
      }
    }
    if (!object) {
      trace?.steps.push({ stage: 'clarification', candidates: 0 });
      return {
        kind: 'clarification',
        text: 'Укажи название или UUID объекта либо открой его карточку.',
      };
    }
    const { type, id } = object;
    const operation = entityTools.find(([candidate]) => candidate === type);
    const card = await read(operation ? entityCard(operation) : hostingCard, {
      id,
    });
    if (
      (target?.topic === 'relations' || target?.topic === 'dependencies') &&
      type === 'Product'
    ) {
      const { nodes, edges } = await read(productDependencies, { id });
      const objects = new Map(nodes.map((node) => [node.id, node]));
      const labels: Record<string, string> = {
        depends_on: 'зависит от',
        uses: 'использует',
        integrates_with: 'интегрируется с',
      };
      const used = new Set<string>();
      const lines = edges.flatMap((edge) => {
        const source = objects.get(edge.source);
        const target = objects.get(edge.target);
        if (!source || !target) return [];
        used.add(source.id);
        used.add(target.id);
        return [`• ${source.name} ${labels[edge.relation]} «${target.name}».`];
      });
      return answer(
        lines.length
          ? `Зависимости сервисов продукта «${card.name}»\n${lines.join('\n')}`
          : `У сервисов продукта «${card.name}» нет записанных зависимостей.`,
        [
          ...link(type, card.slug, card.name),
          ...nodes
            .filter((node) => used.has(node.id))
            .flatMap((node) => link(node.kind, node.slug, node.name)),
        ],
      );
    }
    const related = await read(
      objectRelations,
      { object_type: type, id },
      ({ incoming, outgoing }) => ({
        incoming: incoming.length,
        outgoing: outgoing.length,
      }),
    );
    if (target?.topic === 'dependencies' && type === 'Service') {
      const labels: Record<string, string> = {
        depends_on: 'Зависит от',
        uses: 'Использует',
        integrates_with: 'Интегрируется с',
      };
      const edges = related.outgoing.filter(
        ({ relation_type }) => relation_type in labels,
      );
      return answer(
        edges.length
          ? `Зависимости сервиса «${card.name}»\n${edges.map((edge) => `• ${labels[edge.relation_type]} «${edge.target_name}».`).join('\n')}`
          : `У сервиса «${card.name}» нет записанных зависимостей.`,
        [
          ...link(type, card.slug, card.name),
          ...edges.flatMap((edge) =>
            link(edge.target_type, edge.target_slug, edge.target_name),
          ),
        ],
      );
    }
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
      const history = await read(objectHistory(type), { id, limit: 8 });
      return await explain(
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
      if (type !== 'Service') {
        trace?.steps.push({ stage: 'clarification', candidates: 0 });
        return {
          kind: 'clarification',
          text: 'Расчёт влияния доступен для сервисов. Укажи нужный сервис.',
        };
      }
      const impact = await read(serviceImpact, { object_type: type, id });
      return await explain(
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
      trace?.steps.push({
        stage: 'answer',
        source: 'server',
        links: links.length,
      });
      return {
        kind: 'answer',
        links,
        text: redact(
          ownerText + source + (card.archived_at ? ' Объект в архиве.' : ''),
        ),
      };
    }

    const incoming = related.incoming.slice(0, 15);
    const outgoing = related.outgoing.slice(0, 15);
    const facts = {
      object: {
        name: card.name,
        type,
        archived: !!card.archived_at,
        needs_attention: card.needs_attention,
        attention_note: card.attention_note,
      },
      responsibility: { owner: owner?.name, source: inherited_from?.name },
      incoming: incoming.map((edge) => [edge.relation_type, edge.source_name]),
      outgoing: outgoing.map((edge) => [edge.relation_type, edge.target_name]),
    };
    return await explain(facts, [
      ...links,
      ...incoming.flatMap((edge) =>
        link(edge.source_type, edge.source_slug, edge.source_name),
      ),
      ...outgoing.flatMap((edge) =>
        link(edge.target_type, edge.target_slug, edge.target_name),
      ),
    ]);
  } catch (error) {
    trace?.steps.push({
      stage: 'failure',
      reason: stream?.signal.aborted
        ? 'aborted'
        : error instanceof ModelUnavailable
          ? 'model_unavailable'
          : error instanceof DomainError
            ? error.status
            : 'read_error',
    });
    if (stream?.signal.aborted) throw error;
    if (
      error instanceof DomainError &&
      (error.status === 401 || error.status === 403)
    )
      throw error;
    if (error instanceof ModelUnavailable)
      return {
        kind: 'model_unavailable',
        text: 'Модель чата недоступна. Попробуй позже.',
      };
    if (error instanceof DomainError && error.status === 404)
      return {
        kind: 'clarification',
        text: 'Объект недоступен. Укажи другую карточку.',
      };
    console.error('CHAT_CATALOG_READ_FAILED');
    return {
      kind: 'read_error',
      text: 'Не удалось прочитать каталог. Повтори вопрос.',
    };
  } finally {
    if (trace)
      console.info(
        'ATLAS_CHAT_READ',
        JSON.stringify({
          section: message.context.section,
          context_type: opened?.type,
          duration_ms: Math.round(performance.now() - trace.startedAt),
          steps: trace.steps,
        }),
      );
  }
}
