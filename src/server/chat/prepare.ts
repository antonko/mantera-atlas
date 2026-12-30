import type { Pool } from 'pg';
import { z } from 'zod';
import type { ChatMessage, ChatProposal, ChatResponse } from '@/chat/contract';
import { requireChatSession } from '@/server/auth/chat-session';
import { previewArchive, type Relations } from '@/server/domain/catalog';
import {
  applyCatalogChanges,
  catalogMutation,
  catalogPlan,
  catalogSearch,
  entityCard,
  entityTools,
  executeCatalogOperation,
  hostingCard,
  requireCatalogAccess,
} from '@/server/domain/catalog-operations';
import {
  configurations,
  entityLabels,
  entityPaths,
  objectTypeSchema,
} from '@/server/domain/catalog-schema';
import { desiredSlug, desiredStateSchema } from '@/server/domain/desired-state';
import { DomainError } from '@/server/domain/errors';
import {
  type ChatCatalogRead,
  formatPlan,
  prepareStructuredChange,
} from './changes';
import { chatRedactor } from './privacy';
import { signProposal } from './proposal';

function relationEnvironment({
  environment,
  target_environment,
}: Relations['incoming'][number]) {
  if (!environment) return '';
  return target_environment && target_environment !== environment
    ? ` · ${environment} → ${target_environment}`
    : ` · ${environment}`;
}

const lifecycle = z.strictObject({
  action: z.enum(['archive', 'restore', 'revert']),
  type: objectTypeSchema,
  target: z.string().min(1),
  target_revision: z.number().int().positive().optional(),
});
const batch = z.strictObject({
  action: z.literal('apply_changes'),
  desired: desiredStateSchema,
});
const clarify = (text: string): ChatResponse => ({
  kind: 'clarification',
  text,
});

export async function prepareChange(
  pool: Pool,
  token: string,
  message: ChatMessage,
  candidate: unknown,
  signal: AbortSignal,
  trace: (name: string) => void,
): Promise<ChatResponse | undefined> {
  const identify = async () => {
    signal.throwIfAborted();
    const user = await requireChatSession(pool, token);
    signal.throwIfAborted();
    return user;
  };
  requireCatalogAccess(await identify(), 'editor');
  const read: ChatCatalogRead = (op, args) =>
    executeCatalogOperation(pool, op, args, async () => {
      const user = requireCatalogAccess(await identify(), 'editor');
      trace(op.name);
      return user;
    });
  const redact = chatRedactor(token);
  if (redact(message.text) !== message.text)
    return clarify('Укажи поручение без учётных данных.');
  function propose(
    data: Omit<ChatProposal, 'id' | 'expires' | 'signature' | 'confirmation'>,
  ): ChatResponse {
    let sensitive = false;
    function inspect(_: string, value: unknown) {
      if (typeof value === 'string' && redact(value) !== value)
        sensitive = true;
      return value;
    }
    const args = JSON.stringify(data.arguments, inspect);
    const preview =
      typeof data.consequences === 'string'
        ? data.consequences
        : data.consequences
            .flatMap(({ title, rows }) => [
              title,
              ...rows.map(({ field, before, after }) =>
                before === undefined
                  ? `${field}: ${after}`
                  : `${field}: ${before} → ${after}`,
              ),
            ])
            .join('\n');
    if (sensitive || redact(preview) !== preview)
      return clarify('Укажи поручение без учётных данных.');
    if (preview.length > 12000 || args.length > 30000)
      return clarify('Сократи поручение или раздели пакет.');
    const proposal = signProposal(token, {
      ...data,
      id: message.id,
      confirmation: true,
    });
    if (
      Buffer.byteLength(
        JSON.stringify({
          kind: 'execute',
          session: message.session,
          id: message.id,
          proposal,
        }),
      ) >
      64 * 1024
    )
      return clarify('Сократи поручение или раздели пакет.');
    return { kind: 'proposal', proposal };
  }
  const result = await prepareStructuredChange(
    token,
    message,
    candidate,
    read,
    propose,
  );
  if (result) return result;
  if (message.draft) return clarify('Начни новое поручение.');

  const desired = batch.safeParse(candidate);
  if (desired.success) {
    const { section, object } = message.context;
    const unscoped = desired.data.desired.objects.filter(
      (item) =>
        item.object_type === 'Service' && item.fields.environment === undefined,
    );
    if (
      section === entityPaths.Service &&
      object?.type === 'Service' &&
      object.environment &&
      unscoped.length
    ) {
      const entry = entityTools.find(([type]) => type === 'Service');
      if (!entry) throw new Error('SERVICE_TOOL_MISSING');
      const current = await read(entityCard(entry), { id: object.id });
      for (const item of unscoped) {
        try {
          if (desiredSlug(item) !== current.slug) continue;
        } catch (error) {
          if (error instanceof DomainError)
            return clarify(redact(error.message));
          throw error;
        }
        if (
          !('product_id' in current) ||
          !configurations(current).some(
            (c) => c.environment === object.environment,
          )
        )
          return clarify('У сервиса нет выбранного окружения.');
        item.fields.environment = object.environment;
      }
    }
    const plan = await read(catalogPlan, desired.data.desired);
    if (plan.errors.length)
      return clarify(redact(JSON.stringify(plan.errors, null, 2)));
    return propose({
      operation: applyCatalogChanges.name,
      batch: {
        creates: plan.changes
          .filter((c) => c.action === 'create')
          .map((c) => `${c.object_type}/${c.slug}`),
      },
      arguments: z
        .record(z.string(), z.json())
        .parse({ ...desired.data.desired, plan_id: plan.plan_id }),
      revisions: [],
      consequences: formatPlan(plan.changes),
    });
  }

  const parsed = lifecycle.safeParse(candidate);
  if (!parsed.success) return;
  const { action, type, target, target_revision } = parsed.data;
  let id: string;
  if (target === 'current') {
    const { object, section } = message.context;
    if (object?.type !== type || entityPaths[type] !== section)
      return clarify(
        'Открой карточку нужного объекта или выбери его в каталоге.',
      );
    id = object.id;
  } else {
    const found = await read(catalogSearch, {
      q: target,
      object_type: type,
      exact: true,
      archive: action === 'restore' ? 'archived' : 'active',
      page_size: 10,
    });
    if (found.total !== 1)
      return clarify(
        found.total
          ? `Какой объект выбрать? ${found.items.map((item) => `«${item.name}» (${item.slug})`).join(', ')}.`
          : `Не найден объект «${target}».`,
      );
    id = found.items[0].id;
  }

  const operation = catalogMutation(type, action);
  if (action === 'archive') {
    requireCatalogAccess(await identify(), 'editor');
    trace('preview_archive');
    let plan: Awaited<ReturnType<typeof previewArchive>>;
    try {
      plan = await previewArchive(pool, type, id);
    } catch (error) {
      if (error instanceof DomainError && error.status < 500)
        return clarify(redact(error.message));
      throw error;
    }
    const { relations, expected_revision, plan_id } = plan;
    const affected = [
      ...relations.incoming.map(
        (edge) =>
          `Входящая · ${entityLabels[edge.source_type]} · ${edge.source_name} (${edge.source_slug})${relationEnvironment(edge)}`,
      ),
      ...relations.outgoing.map(
        (edge) =>
          `Исходящая · ${entityLabels[edge.target_type]} · ${edge.target_name} (${edge.target_slug})${relationEnvironment(edge)}`,
      ),
    ];
    const consequences = [plan.message, ...affected].join('\n');
    if (consequences.length > 12000)
      return clarify(
        'Список связей слишком велик для чата. Проверь и подтверди архивирование в карточке объекта.',
      );
    return propose({
      operation: operation.name,
      arguments: { id, expected_revision, plan_id },
      revisions: [{ type, id, revision: expected_revision }],
      consequences: redact(consequences),
    });
  }
  const entry = entityTools.find(([candidate]) => candidate === type);
  const card = entry
    ? await read(entityCard(entry), { id })
    : await read(hostingCard, { id });
  if (card.archived_at && action !== 'restore')
    return clarify('Объект в архиве. Сначала восстанови его.');
  const revisions = [{ type, id, revision: card.revision }];
  const args = { id, expected_revision: card.revision };
  let consequences: string;
  if (action === 'restore') {
    consequences = `Вернуть «${card.name}» из архива.`;
  } else {
    if (!target_revision) return clarify('Укажи целевую версию для отката.');
    consequences = `Откатить «${card.name}» к версии ${target_revision} новым событием.`;
  }
  const input = operation.schema.parse(
    target_revision === undefined ? args : { ...args, target_revision },
  );
  return propose({
    operation: operation.name,
    arguments: z.record(z.string(), z.json()).parse(input),
    revisions,
    consequences: redact(consequences),
  });
}
