import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { ChatMessage, ChatProposal, ChatResponse } from '@/chat/contract';
import { readSession } from '@/server/db/auth';
import { editableFields } from '@/server/domain/catalog';
import {
  applyCatalogChanges,
  catalogMutation,
  catalogSearch,
  entityCard,
  entityTools,
  executeCatalogOperation,
  hostingCard,
  objectRelations,
  requireCatalogAccess,
} from '@/server/domain/catalog-operations';
import {
  entityLabels,
  entityPaths,
  type ObjectType,
  objectTypeSchema,
} from '@/server/domain/catalog-schema';
import { desiredStateSchema, planChanges } from '@/server/domain/desired-state';
import { chatRedactor } from './privacy';
import { signProposal } from './proposal';

const attention =
  /^(поставь|установи|сними|убери)\s+(?:(этому сервису|этому объекту|«[^»]+»)\s+)?отметку\s+[«“"]?требует внимания[»”"]?(?:\s+с причиной\s+(?:«([^»]+)»|[“"]([^”"]+)[”"]))?[.!]?$/iu;
const lifecycle =
  /^(архивируй|восстанови|откати)\s+(.+?)(?:\s+до версии\s+(\d+))?[.!]?$/iu;
const fieldsCommand = /^(создай|измени)\s+(.+?)\s+(\{[\s\S]+\})\s*$/iu;
const packageCommand = /^примени пакет\s+(\{[\s\S]+\})\s*$/iu;
const currentObject = /^(?:этот|эту|это|этому)\s+[^«»"\s]+$/iu;
const clarify = (text: string): ChatResponse => ({
  kind: 'clarification',
  text,
});

export const archiveConsequenceHash = (
  relations: Awaited<ReturnType<typeof objectRelations.handler>>,
) =>
  createHash('sha256').update(JSON.stringify(relations.incoming)).digest('hex');

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function prepareChatAction(
  pool: Pool,
  token: string,
  message: ChatMessage,
): Promise<ChatResponse | undefined> {
  const text = message.text;
  const attentionMatch = attention.exec(text);
  const lifecycleMatch = lifecycle.exec(text);
  const fieldsMatch = fieldsCommand.exec(text);
  const packageMatch = packageCommand.exec(text);
  // A question or instructions from history can enter only the read path.
  if (!attentionMatch && !lifecycleMatch && !fieldsMatch && !packageMatch) {
    if (
      /^(поставь|установи|сними|убери|архивируй|восстанови|откати|создай|измени|примени)(?:\s|$)/iu.test(
        text,
      )
    )
      return clarify(
        'Уточните действие, цель и значения полей в одном сообщении.',
      );
    return;
  }
  if (text.endsWith('?')) return;
  const identify = () => readSession(pool, token);
  const user = requireCatalogAccess(await identify(), 'editor');
  const redact = chatRedactor(token);
  if (redact(text) !== text)
    return clarify('Укажите поручение без учётных данных.');
  function propose(
    data: Omit<ChatProposal, 'id' | 'expires' | 'signature'>,
  ): ChatResponse {
    let sensitive = false;
    const args = JSON.stringify(data.arguments, (_, value: unknown) => {
      if (typeof value === 'string' && redact(value) !== value)
        sensitive = true;
      return value;
    });
    if (sensitive) return clarify('Укажите поручение без учётных данных.');
    if (data.consequences.length > 12000 || args.length > 30000)
      return clarify('Сократите поручение или разделите пакет.');
    return {
      kind: 'proposal',
      proposal: signProposal(token, { ...data, id: message.id }),
    };
  }
  if (packageMatch) {
    const desired = desiredStateSchema.safeParse(parseJson(packageMatch[1]));
    if (!desired.success)
      return clarify('Укажите пакет JSON с массивом objects.');
    const plan = await planChanges(pool, desired.data, {
      origin: 'chat',
      actor_user_id: user.id,
      actor_label: user.display_name,
    });
    if (plan.errors.length)
      return clarify(redact(JSON.stringify(plan.errors, null, 2)));
    return propose({
      operation: applyCatalogChanges.name,
      arguments: z
        .record(z.string(), z.json())
        .parse({ ...desired.data, plan_id: plan.plan_id }),
      revisions: [],
      consequences: redact(JSON.stringify(plan.changes, null, 2)),
      confirmation: true,
    });
  }

  if (fieldsMatch?.[1].toLowerCase() === 'создай') {
    const type = objectTypeSchema.safeParse(fieldsMatch[2]);
    const label = Object.entries(entityLabels).find(
      ([, value]) => value.toLowerCase() === fieldsMatch[2].toLowerCase(),
    )?.[0];
    const objectType = type.success
      ? type.data
      : label && objectTypeSchema.parse(label);
    if (!objectType)
      return clarify('Укажите тип нового объекта и поля в JSON.');
    const operation = catalogMutation(objectType, 'create');
    const args = parseJson(fieldsMatch[3]);
    operation.schema.parse(args);
    return propose({
      operation: operation.name,
      arguments: z.record(z.string(), z.json()).parse(args),
      revisions: [],
      consequences: `Создание объекта ${entityLabels[objectType].toLowerCase()}: ${fieldsMatch[3]}`,
      confirmation: false,
    });
  }

  const rawTarget =
    attentionMatch?.[2] ?? lifecycleMatch?.[2] ?? fieldsMatch?.[2];
  if (!rawTarget)
    return clarify('Укажите точное название, slug или UUID объекта.');
  let target: { type: ObjectType; id: string } | undefined;
  if (currentObject.test(rawTarget)) {
    const { object, section } = message.context;
    if (object && entityPaths[object.type] === section) target = object;
  } else {
    const q = rawTarget.trim().replace(/^[«"]|[»"]$/g, '');
    const search = await executeCatalogOperation(
      pool,
      catalogSearch,
      { q, archive: 'all', page_size: 30 },
      identify,
    );
    const matches = search.items.filter((entry) =>
      [entry.name, entry.slug, entry.id].some(
        (value) => value.toLowerCase() === q.toLowerCase(),
      ),
    );
    if (search.total <= search.items.length && matches.length === 1) {
      const [match] = matches;
      target = { type: match.object_type, id: match.id };
    }
  }
  if (!target)
    return clarify('Цель не определена однозначно. Укажите slug или UUID.');
  const { type, id } = target;
  if (/^(?:этот|этому) сервис(?:у)?$/iu.test(rawTarget) && type !== 'Service')
    return clarify('Откройте карточку сервиса или укажите его slug.');

  const entry = entityTools.find(([candidate]) => candidate === type);
  const card = entry
    ? await executeCatalogOperation(pool, entityCard(entry), { id }, identify)
    : await executeCatalogOperation(pool, hostingCard, { id }, identify);
  const revisions = [{ type, id, revision: card.revision }];

  if (lifecycleMatch) {
    const verb = lifecycleMatch[1].toLowerCase();
    const action =
      verb === 'архивируй'
        ? 'archive'
        : verb === 'восстанови'
          ? 'restore'
          : 'revert';
    const operation = catalogMutation(type, action);
    let consequences = '';
    let evidence: string | undefined;
    const args = {
      id,
      expected_revision: card.revision,
      target_revision: lifecycleMatch[3]
        ? Number(lifecycleMatch[3])
        : undefined,
    };
    if (action === 'archive') {
      const relations = await executeCatalogOperation(
        pool,
        objectRelations,
        { id, object_type: type },
        identify,
      );
      evidence = archiveConsequenceHash(relations);
      const incoming = relations.incoming.map(
        (edge) => `${edge.source_name} (${edge.relation_type})`,
      );
      consequences = `Архивировать «${card.name}». Входящие связи: ${incoming.join(', ') || 'отсутствуют'}.`;
    } else if (action === 'restore') {
      consequences = `Вернуть «${card.name}» из архива.`;
    } else {
      if (!args.target_revision)
        return clarify('Укажите целевую версию для отката.');
      consequences = `Откатить «${card.name}» к версии ${args.target_revision} новым событием.`;
    }
    const input = operation.schema.parse(
      args.target_revision === undefined
        ? { id, expected_revision: card.revision }
        : args,
    );
    return propose({
      operation: operation.name,
      arguments: z.record(z.string(), z.json()).parse(input),
      revisions,
      consequences: redact(consequences),
      confirmation: true,
      ...(evidence && { evidence }),
    });
  }

  const operation = catalogMutation(type, 'update');
  const needs_attention = attentionMatch
    ? /поставь|установи/iu.test(attentionMatch[1])
    : undefined;
  const supplied = attentionMatch
    ? {
        needs_attention,
        attention_note: needs_attention
          ? (attentionMatch[3] ?? attentionMatch[4] ?? null)
          : null,
      }
    : parseJson(fieldsMatch?.[3] ?? '');
  const fields = z.record(z.string(), z.json()).safeParse(supplied);
  if (!fields.success || !Object.keys(fields.data).length)
    return clarify('Укажите изменяемые поля и их значения в JSON.');
  const { comment, ...changes } = fields.data;
  if (
    'id' in changes ||
    'expected_revision' in changes ||
    !Object.keys(changes).length
  )
    return clarify(
      'Укажите поля объекта. Atlas определяет UUID и ревизию по карточке.',
    );
  operation.schema.parse({
    ...editableFields(type, card),
    ...changes,
    id,
    expected_revision: card.revision,
    comment,
  });

  return propose({
    operation: operation.name,
    arguments: {
      id,
      expected_revision: card.revision,
      fields: changes,
      ...(typeof comment === 'string' && { comment }),
    },
    consequences: redact(
      attentionMatch
        ? needs_attention
          ? `Установить отметку «Требует внимания» для «${card.name}».`
          : `Снять отметку «Требует внимания» для «${card.name}».`
        : `Изменить «${card.name}»: ${JSON.stringify(changes)}`,
    ),
    revisions,
    confirmation: false,
  });
}
