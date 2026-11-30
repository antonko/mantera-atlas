import { z } from 'zod';
import type { ChatMessage, ChatProposal, ChatResponse } from '@/chat/contract';
import {
  editableFields,
  generatedSlug,
  referenceTargets,
} from '@/server/domain/catalog';
import {
  catalogMutation,
  catalogPlan,
  catalogSearch,
  entityCard,
  entityTools,
  type executeCatalogOperation,
  hostingCard,
  objectList,
} from '@/server/domain/catalog-operations';
import {
  entityFieldsSchemas,
  entityLabels,
  entityPaths,
  type ObjectType,
  objectTypeSchema,
  serviceRelations,
} from '@/server/domain/catalog-schema';
import { validationCorrections } from '@/server/domain/validation';
import { signDraft, validDraft } from './proposal';

const fieldsSchema = z.record(z.string(), z.json());
const single = z.strictObject({
  action: z.enum(['create', 'patch']),
  type: objectTypeSchema,
  target: z.string().min(1).optional(),
  fields: fieldsSchema,
  relation: z
    .strictObject({
      field: z.enum(Object.keys(serviceRelations)),
      target: z.string().min(1),
      required: z.boolean().optional(),
      purpose: z.string().min(1).optional(),
    })
    .optional(),
});
const ownership = z.strictObject({
  action: z.literal('assign_owner'),
  team: z.string().min(1),
  createTeam: z.boolean().optional(),
  product: z.string().min(1).optional(),
  services: z.array(z.string().min(1)).min(1).max(200).optional(),
});
const groupPatch = z.strictObject({
  action: z.literal('batch_patch'),
  type: objectTypeSchema,
  targets: z.array(z.string().min(1)).min(1).max(200).optional(),
  product: z.string().min(1).optional(),
  fields: z.record(z.string(), z.string().min(1).max(4000)),
});
export const changeInstructions =
  'Подготовить предложение на подтверждение. Для создания или правки передай {action:"create"|"patch",type, target?, fields, relation?}. type — тип Atlas, target для patch — UUID, slug, точное имя или current для открытой карточки. fields — ключи доменной схемы с JSON-значениями, для ссылок *_id допустимо также точное имя или slug. relation={field,target,required?,purpose?} добавляет или меняет связь сервиса. Для снятия связей передай итоговое значение поля, прочитав текущие связи и сохранив остальные. Для черновика создания передай только недостающие поля. Для групп доступны {action:"batch_patch",type,targets? или product?,fields}, {action:"assign_owner",team,product? или services?,createTeam?} и {action:"apply_changes",desired:{objects:[...]}} в формате plan_changes. Для архивации, возврата и отката передай {action:"archive"|"restore"|"revert",type,target,target_revision?}, для revert обязательна целевая версия. Физическое удаление недоступно. Объясни это и предложи архивирование, если пользователь просит удалить объект навсегда. Архивация сохраняет связи. Если пользователь просит ещё и снять связи, прочитай их и предложи отдельно согласовать правки исходных объектов перед архивированием.';
type Propose = (
  data: Omit<ChatProposal, 'id' | 'expires' | 'signature' | 'confirmation'>,
) => ChatResponse;
export type ChatCatalogRead = <R>(
  operation: Parameters<typeof executeCatalogOperation<R>>[1] & {
    name: string;
  },
  args: unknown,
) => Promise<R>;
class Clarification extends Error {}
function clarify(
  message = 'Не удалось подготовить изменение. Уточни цель или параметры правки.',
): never {
  throw new Clarification(message);
}

function explainValidation(
  issues: z.ZodError['issues'],
  shape: Readonly<Record<string, z.ZodType>>,
  fields: Record<string, unknown>,
): never {
  const lines = issues.map((issue) => {
    const path = issue.path.map(String).join('.');
    const field =
      issue.path.length === 1 && Object.hasOwn(shape, path)
        ? shape[path]
        : undefined;
    const correction =
      field && validationCorrections.get(field)?.suggest(fields[path]);
    const label = path ? `\`${path}\` — ` : '';
    const formattedCorrection =
      typeof correction === 'string' ? correction : JSON.stringify(correction);
    const suggestion =
      correction !== undefined && field?.safeParse(correction).success
        ? ` Использовать \`${formattedCorrection}\`?`
        : '';
    return `- ${label}${issue.message}.${suggestion}`;
  });
  clarify(`Проверь значения полей.\n\n${lines.join('\n')}`);
}

export async function prepareStructuredChange(
  token: string,
  message: ChatMessage,
  candidate: unknown,
  read: ChatCatalogRead,
  propose: Propose,
): Promise<ChatResponse | undefined> {
  const parsed = single.safeParse(candidate);
  const batch = z
    .discriminatedUnion('action', [ownership, groupPatch])
    .safeParse(candidate);
  if (!parsed.success && !batch.success) return;
  const draft = message.draft;
  async function search(type: ObjectType | undefined, q: string) {
    return read(catalogSearch, {
      q,
      object_type: type,
      exact: true,
      archive: 'all',
      page_size: 10,
    });
  }
  async function exact(type: ObjectType, q: string) {
    const found = await search(type, q);
    if (found.total !== 1)
      clarify(
        found.total
          ? `Выбери точный slug: ${found.items.map((x) => x.slug).join(', ')}.`
          : `Не удалось найти «${q}». Уточни название или slug.`,
      );
    if (found.items[0].object_type !== type)
      clarify('Уточни тип и название объекта.');
    return found.items[0];
  }
  async function prepareBatch(
    change: z.infer<typeof ownership> | z.infer<typeof groupPatch>,
  ) {
    const assignment = change.action === 'assign_owner' ? change : undefined;
    const type = change.action === 'batch_patch' ? change.type : 'Service';
    const named =
      change.action === 'assign_owner' ? change.services : change.targets;
    const newTeam = assignment?.createTeam ? assignment.team : undefined;
    if (
      draft ||
      !!change.product === !!named ||
      (change.product && type !== 'Service')
    )
      clarify();
    const desiredFields: Record<string, string> = {};
    if (assignment) {
      desiredFields.owner_team = newTeam
        ? generatedSlug(newTeam)
        : (await exact('Team', assignment.team)).slug;
      if (newTeam && (await search('Team', newTeam)).total)
        clarify('Такая команда уже существует.');
    } else if (change.action === 'batch_patch') {
      if (!Object.keys(change.fields).length) clarify();
      for (const [key, value] of Object.entries(change.fields)) {
        if (
          key === 'slug' ||
          !Object.hasOwn(entityFieldsSchemas[type].shape, key)
        )
          clarify();
        if (Object.hasOwn(referenceTargets, key)) {
          desiredFields[key.slice(0, -3)] = (
            await exact(
              referenceTargets[key as keyof typeof referenceTargets],
              value,
            )
          ).slug;
        } else desiredFields[key] = value;
      }
    }
    const targets: { slug: string; id: string }[] = [];
    async function members(productId: string) {
      const rows: { slug: string; id: string }[] = [];
      let total: number | undefined;
      for (let page = 1; ; page++) {
        const result = await read(objectList('Service'), {
          product_id: productId,
          page,
          page_size: 50,
          archive: 'active',
        });
        if (
          !result.total ||
          result.total + (newTeam ? 1 : 0) > 200 ||
          (total !== undefined && result.total !== total) ||
          !result.items.length
        )
          clarify('Выборка пуста, изменилась или превышает лимит пакета.');
        total = result.total;
        for (const row of result.items) {
          if (!('product_id' in row) || row.product_id !== productId) clarify();
          rows.push(row);
        }
        if (rows.length >= total) break;
      }
      if (
        rows.length !== total ||
        new Set(rows.map((row) => row.id)).size !== total
      )
        clarify('Неполная выборка. Повтори запрос.');
      return rows;
    }
    const product = change.product
      ? await exact('Product', change.product)
      : undefined;
    if (product) targets.push(...(await members(product.id)));
    else for (const name of named ?? []) targets.push(await exact(type, name));
    if (
      new Set(targets.map((x) => x.id)).size !== targets.length ||
      targets.length + (newTeam ? 1 : 0) > 200
    )
      clarify();
    const objects = [
      ...(newTeam
        ? [
            {
              object_type: 'Team',
              slug: desiredFields.owner_team,
              fields: { name: newTeam },
            },
          ]
        : []),
      ...targets.map((target) => ({
        object_type: type,
        slug: target.slug,
        fields: desiredFields,
      })),
    ];
    const plan = await read(catalogPlan, { objects });
    if (plan.errors.length)
      clarify(plan.errors.map((x) => x.error.message).join('\n'));
    if (plan.changes.length !== objects.length) clarify();
    for (const c of plan.changes) {
      const item = objects[c.index];
      if (!item || item.object_type !== c.object_type || c.slug !== item.slug)
        clarify();
      if (newTeam && c.index === 0) {
        if (c.action !== 'create' || c.fields.name?.after !== newTeam)
          clarify('План больше не создаёт запрошенную команду.');
      } else if (
        c.action === 'create' ||
        Object.entries(c.fields).some(
          ([key, diff]) =>
            !Object.hasOwn(desiredFields, key) ||
            diff.after !== desiredFields[key],
        )
      )
        clarify();
    }
    if (product) {
      const again = await members(product.id);
      if (
        again.length !== targets.length ||
        again.some((row, i) => row.id !== targets[i].id)
      )
        clarify('Состав группы изменился. Повтори запрос.');
    }
    return propose({
      operation: 'apply_changes',
      batch: {
        creates: plan.changes
          .filter((c) => c.action === 'create')
          .map((c) => `${c.object_type}/${c.slug}`),
        selection: {
          candidate: z.record(z.string(), z.json()).parse(change),
          productId: product?.id,
        },
      },
      arguments: z
        .record(z.string(), z.json())
        .parse({ objects, plan_id: plan.plan_id }),
      revisions: plan.changes.flatMap((c) => {
        if (c.revision === null) return [];
        const target = targets.find((row) => row.slug === c.slug);
        if (!target) clarify();
        return [{ type: c.object_type, id: target.id, revision: c.revision }];
      }),
      consequences: formatPlan(plan.changes),
    });
  }
  try {
    if (batch.success) return await prepareBatch(batch.data);
    if (!parsed.success) return;
    const { action, type, target, relation } = parsed.data;
    const fields: Record<string, unknown> = {};
    const supplied = { ...parsed.data.fields };
    if (draft) {
      if (
        !validDraft(token, draft) ||
        draft.type !== type ||
        action !== 'create' ||
        target ||
        relation ||
        Object.keys(supplied).some((k) => !draft.missing.includes(k))
      )
        clarify(
          'Уточнение больше не относится к этому поручению. Начни создание заново.',
        );
      Object.assign(fields, draft.fields, supplied);
    } else {
      if (action === 'create' && (target || relation)) clarify();
      if (action === 'patch' && !target) clarify('Укажи объект для изменения.');
      Object.assign(fields, supplied);
    }
    if (relation && (type !== 'Service' || action !== 'patch')) clarify();
    const confirmed = fieldsSchema.parse(fields);
    for (const [key, value] of Object.entries(confirmed)) {
      if (typeof value === 'string' && Object.hasOwn(referenceTargets, key))
        fields[key] = (
          await exact(
            referenceTargets[key as keyof typeof referenceTargets],
            value,
          )
        ).id;
      if (
        key === 'kind' &&
        typeof value === 'string' &&
        value.toLowerCase() === 'postgresql'
      )
        fields[key] = 'postgres';
    }
    const op = catalogMutation(type, action === 'create' ? 'create' : 'update');
    if (action === 'create') {
      const checked = op.schema.safeParse(fields);
      if (!checked.success) {
        const issues = checked.error.issues;
        const missing = issues.flatMap((issue) =>
          typeof issue.path[0] === 'string' &&
          !Object.hasOwn(fields, issue.path[0])
            ? [issue.path[0]]
            : [],
        );
        if (missing.length !== issues.length || draft)
          explainValidation(issues, op.schema.shape, fields);
        return {
          kind: 'clarification',
          text: `Уточни ${missing.map((k) => (k === 'name' ? 'название' : k === 'kind' ? 'тип или движок' : k)).join(' и ')}.`,
          draft: signDraft(token, {
            id: message.id,
            action,
            type,
            fields: confirmed,
            missing,
          }),
        };
      }
      for (const q of new Set([
        String(fields.name),
        String(fields.slug ?? generatedSlug(String(fields.name))),
      ])) {
        if ((await search(type, q)).total)
          clarify('Объект с таким названием или slug уже существует.');
      }
      return propose({
        operation: op.name,
        arguments: z.record(z.string(), z.json()).parse(fields),
        revisions: [],
        consequences: `Создать ${entityLabels[type]}: ${JSON.stringify(confirmed)}.`,
      });
    }
    if (!target) clarify();
    const opened = message.context.object;
    const object =
      target === 'current'
        ? opened &&
          opened.type === type &&
          entityPaths[type] === message.context.section
          ? opened
          : undefined
        : await exact(type, target);
    if (!object) clarify();
    const entry = entityTools.find((x) => x[0] === type);
    const card = entry
      ? await read(entityCard(entry), { id: object.id })
      : await read(hostingCard, { id: object.id });
    const previous = editableFields(type, card);
    let relationSummary = '';
    if (relation) {
      const def =
        serviceRelations[relation.field as keyof typeof serviceRelations];
      const matches = await read(catalogSearch, {
        q: relation.target,
        exact: true,
        page_size: 10,
      });
      const item = matches.items[0];
      if (matches.total !== 1 || item?.object_type !== def.target)
        clarify('Уточни тип и точный slug связанного объекта.');
      const rows = z
        .array(z.record(z.string(), z.json()))
        .parse(previous[relation.field]);
      const old = rows.find((row) => row[def.key] === item.id);
      relationSummary = `\n${relation.field}: «${item.name}» (${item.slug}), ${JSON.stringify({ required: relation.required, purpose: relation.purpose })}`;
      const next = {
        ...old,
        [def.key]: item.id,
        ...(relation.required !== undefined && { required: relation.required }),
        ...(relation.purpose && { purpose: relation.purpose }),
      };
      fields[relation.field] = old
        ? rows.map((row) => (row === old ? next : row))
        : [...rows, next];
    }
    if (
      !Object.keys(fields).length ||
      Object.keys(fields).some((k) => !Object.hasOwn(previous, k))
    )
      clarify();
    const checked = op.schema.safeParse({
      ...previous,
      ...fields,
      id: card.id,
      expected_revision: card.revision,
    });
    if (!checked.success)
      explainValidation(checked.error.issues, op.schema.shape, fields);
    return propose({
      operation: op.name,
      arguments: {
        id: card.id,
        expected_revision: card.revision,
        fields: z.record(z.string(), z.json()).parse(fields),
      },
      revisions: [{ type, id: card.id, revision: card.revision }],
      consequences:
        [
          `${entityLabels[type]} · «${card.name}» (${card.slug})`,
          ...Object.entries(confirmed).map(
            ([key, value]) =>
              `${key === 'name' ? 'Название' : key}: ${JSON.stringify(previous[key])} → ${JSON.stringify(value)}`,
          ),
        ].join('\n') + relationSummary,
    });
  } catch (error) {
    if (error instanceof Clarification || error instanceof z.ZodError)
      return {
        kind: 'clarification',
        text:
          error instanceof Clarification
            ? error.message
            : 'Проверь тип и значения полей.',
      };
    throw error;
  }
}
export function formatPlan(
  changes: Awaited<ReturnType<typeof catalogPlan.handler>>['changes'],
) {
  function value(input: unknown) {
    return input === null
      ? 'не задано'
      : typeof input === 'string'
        ? input
        : JSON.stringify(input);
  }
  const fields: Record<string, string> = {
    owner_team: 'Команда-владелец',
    name: 'Название',
    description: 'Описание',
  };
  return changes
    .map((change) => {
      const action = {
        create: 'создание',
        update: 'изменение',
        unchanged: 'без изменений',
      }[change.action];
      const lines = Object.entries(change.fields).map(
        ([key, diff]) =>
          `${fields[key] ?? key}: ${value(diff.before)} → ${value(diff.after)}`,
      );
      return [
        `${entityLabels[change.object_type]} · ${change.slug} · ${action}`,
        ...lines,
      ].join('\n');
    })
    .join('\n\n');
}
