import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { ChatMessage, ChatProposal, ChatResponse } from '@/chat/contract';
import { readSession } from '@/server/db/auth';
import { editableFields } from '@/server/domain/catalog';
import {
  applyCatalogChanges,
  catalogMutation,
  catalogPlan,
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
import { desiredStateSchema } from '@/server/domain/desired-state';
import {
  type ChatCatalogRead,
  formatPlan,
  prepareStructuredChange,
} from './changes';
import {
  currentObject,
  extractFieldEdit,
  fieldCommand,
  fieldValue,
  targetType,
} from './field-intent';
import { chatRedactor } from './privacy';
import { signProposal } from './proposal';

const attention =
  /^(поставь|установи|сними|убери)\s+(?:(этому сервису|этому объекту|«[^»]+»)\s+)?отметку\s+[«“"]?требует внимания[»”"]?(?:\s+с причиной\s+(?:«([^»]+)»|[“"]([^”"]+)[”"]))?[.!]?$/iu;
const lifecycle =
  /^(архивируй|восстанови|откати)\s+(.+?)(?:\s+до версии\s+(\d+))?[.!]?$/iu;
const fieldsCommand = /^(создай|измени)\s+(.+?)\s+(\{[\s\S]+\})\s*$/iu;
const packageCommand = /^примени пакет\s+(\{[\s\S]+\})\s*$/iu;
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

export async function prepareChange(
  pool: Pool,
  token: string,
  message: ChatMessage,
  candidate: unknown,
  signal: AbortSignal,
  trace: (name: string) => void,
): Promise<ChatResponse | undefined> {
  const text = message.text;
  const attentionMatch = attention.exec(text);
  const lifecycleMatch = lifecycle.exec(text);
  const fieldsMatch = fieldsCommand.exec(text);
  const packageMatch = packageCommand.exec(text);
  if (text.endsWith('?')) return;
  const natural =
    !attentionMatch &&
    !lifecycleMatch &&
    !fieldsMatch &&
    !packageMatch &&
    fieldCommand.test(text);
  const identify = async () => {
    signal.throwIfAborted();
    const user = await readSession(pool, token);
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
  if (redact(text) !== text)
    return clarify('Укажи поручение без учётных данных.');
  function propose(
    data: Omit<ChatProposal, 'id' | 'expires' | 'signature'>,
  ): ChatResponse {
    let sensitive = false;
    const args = JSON.stringify(data.arguments, (_, value: unknown) => {
      if (typeof value === 'string' && redact(value) !== value)
        sensitive = true;
      return value;
    });
    if (sensitive || redact(data.consequences) !== data.consequences)
      return clarify('Укажи поручение без учётных данных.');
    if (data.consequences.length > 12000 || args.length > 30000)
      return clarify('Сократи поручение или раздели пакет.');
    const proposal = signProposal(token, { ...data, id: message.id });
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
  if (!fieldsMatch && !packageMatch && !attentionMatch && !lifecycleMatch) {
    const result = await prepareStructuredChange(
      token,
      message,
      candidate,
      read,
      propose,
    );
    if (result) return result;
    if (message.draft) return clarify('Начни новое поручение.');
  }
  let edit: Awaited<ReturnType<typeof extractFieldEdit>>;
  if (natural) {
    edit = extractFieldEdit(text, candidate);
    if (!edit)
      return clarify(
        'Уточни объект, одно поле и его новое значение в одном сообщении.',
      );
  }
  if (packageMatch) {
    const desired = desiredStateSchema.safeParse(parseJson(packageMatch[1]));
    if (!desired.success)
      return clarify('Укажи пакет JSON с массивом objects.');
    const plan = await read(catalogPlan, desired.data);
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
        .parse({ ...desired.data, plan_id: plan.plan_id }),
      revisions: [],
      consequences: formatPlan(plan.changes),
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
    if (!objectType) return clarify('Укажи тип нового объекта и поля в JSON.');
    const operation = catalogMutation(objectType, 'create');
    const args = parseJson(fieldsMatch[3]);
    const fields = operation.schema.parse(args);
    if (!('name' in fields)) return clarify('Укажи название нового объекта.');
    const found = await read(catalogSearch, {
      q: fields.name,
      object_type: objectType,
      exact: true,
      archive: 'all',
      page_size: 1,
    });
    if (found.total) return clarify('Объект с таким названием уже существует.');
    return propose({
      operation: operation.name,
      arguments: z.record(z.string(), z.json()).parse(args),
      revisions: [],
      consequences: `Создание объекта ${entityLabels[objectType].toLowerCase()}: ${fieldsMatch[3]}`,
      confirmation: false,
    });
  }

  const rawTarget =
    attentionMatch?.[2] ??
    lifecycleMatch?.[2] ??
    fieldsMatch?.[2] ??
    edit?.target;
  if (!rawTarget)
    return clarify('Укажи точное название, slug или UUID объекта.');
  let target: { type: ObjectType; id: string } | undefined;
  if (currentObject(rawTarget)) {
    const { object, section } = message.context;
    const requestedType =
      edit?.type ?? targetType(rawTarget.split(/\s+/u).slice(1).join(' '));
    if (
      object &&
      entityPaths[object.type] === section &&
      (!requestedType || requestedType === object.type)
    )
      target = object;
  } else {
    const q = rawTarget.trim().replace(/^[«“"]|[»”"]$/g, '');
    const search = await read(catalogSearch, {
      q,
      archive: 'all',
      object_type: edit?.type,
      exact: true,
      page_size: 10,
    });
    if (search.total === 1) {
      const [match] = search.items;
      target = { type: match.object_type, id: match.id };
    } else if (search.total > 1) {
      return {
        kind: 'clarification',
        text: redact(
          `Какой объект ты имеешь в виду? ${search.items.map((item) => `«${item.name}» (${item.slug})`).join(', ')}. Укажи точный slug или UUID.`,
        ),
      };
    }
  }
  if (!target)
    return clarify('Цель не определена однозначно. Укажи slug или UUID.');
  const { type, id } = target;
  if (/^(?:этот|этому) сервис(?:у)?$/iu.test(rawTarget) && type !== 'Service')
    return clarify('Открой карточку сервиса или укажи его slug.');

  const entry = entityTools.find(([candidate]) => candidate === type);
  const card = entry
    ? await read(entityCard(entry), { id })
    : await read(hostingCard, { id });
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
      const relations = await read(objectRelations, { id, object_type: type });
      evidence = archiveConsequenceHash(relations);
      const incoming = relations.incoming.map(
        (edge) => `${edge.source_name} (${edge.relation_type})`,
      );
      consequences = `Архивировать «${card.name}». Входящие связи: ${incoming.join(', ') || 'отсутствуют'}.`;
    } else if (action === 'restore') {
      consequences = `Вернуть «${card.name}» из архива.`;
    } else {
      if (!args.target_revision)
        return clarify('Укажи целевую версию для отката.');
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
  if (edit) {
    const value = fieldValue(type, edit);
    if (
      value === undefined ||
      (edit.field === 'attention_note' && !card.needs_attention)
    )
      return clarify(
        'Это значение нельзя сохранить в выбранном поле. Уточни поле или значение.',
      );
    const input = operation.schema.parse({
      ...editableFields(type, card),
      [edit.field]: value,
      id,
      expected_revision: card.revision,
    });
    const canonical = (input as Record<string, unknown>)[edit.field];
    const show =
      typeof canonical === 'string'
        ? `«${canonical}»`
        : JSON.stringify(canonical);
    return propose({
      operation: operation.name,
      arguments: {
        id,
        expected_revision: card.revision,
        fields: { [edit.field]: value },
      },
      consequences: redact(`Изменить «${card.name}»: ${edit.field} → ${show}.`),
      success: redact(
        edit.field === 'name'
          ? `Переименовал «${card.name}» в ${show}. Скромность, вижу, в требования не вошла.`
          : `Сохранил для «${card.name}» новое значение поля ${edit.field}: ${show}.`,
      ),
      revisions,
      confirmation: false,
    });
  }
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
    return clarify('Укажи изменяемые поля и их значения в JSON.');
  const { comment, ...changes } = fields.data;
  if (
    'id' in changes ||
    'expected_revision' in changes ||
    !Object.keys(changes).length
  )
    return clarify(
      'Укажи поля объекта. Atlas определяет UUID и ревизию по карточке.',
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
