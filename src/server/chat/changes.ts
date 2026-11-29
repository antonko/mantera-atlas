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
import { currentObject, targetType } from './field-intent';
import { signDraft, validDraft } from './proposal';

const fieldsSchema = z.record(z.string(), z.string().min(1).max(4000));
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
  fields: fieldsSchema,
});
export const changeInstructions =
  'Для create или patch передай {action,type,target?,fields,relation?}. type — тип Atlas, target — дословное имя или «этому сервису», fields — строки с ключами полей модели данных. Для полей *_id укажи дословное имя цели, для kind — дословное название типа или движка. relation={field,target,required?,purpose?}, field — имя массива связей сервиса. При неполном создании передай известные поля. Продолжая подписанный черновик, передай только недостающие значения. Для одинаковой правки нескольких объектов передай {action:"batch_patch",type,targets? или product?,fields}, в targets перечисли дословные имена, product обозначает все сервисы продукта. Для пакетного назначения команды передай {action:"assign_owner",team,product? или services?,createTeam?}, все имена дословно из поручения. Для одиночного скалярного изменения допустим {action:"update",target,field,fieldText,value}. Для явных операций архивации, восстановления, отката, отметки и JSON достаточно {}.';
type Propose = (
  data: Omit<ChatProposal, 'id' | 'expires' | 'signature'>,
) => ChatResponse;
export type ChatCatalogRead = <R>(
  operation: Parameters<typeof executeCatalogOperation<R>>[1] & {
    name: string;
  },
  args: unknown,
) => Promise<R>;
class Clarification extends Error {}
function clarify(
  message = 'Уточни действие, цель и значения в одном поручении.',
): never {
  throw new Clarification(message);
}
const typeWords: Record<ObjectType, string> = {
  Service: 'сервис(?:а|у)?',
  Product: 'продукт(?:а|е)?',
  Team: 'команд[ауы]',
  DataResource: 'ресурс(?:а)? данных',
  Host: '(?:хост|сервер)',
  Repository: 'репозиторий',
  Hosting: 'площадк[ау]',
  KubernetesCluster: '(?:kubernetes-)?кластер',
  ExternalSystem: 'внешн(?:яя|юю) систем[ау]',
  Organization: 'организаци[яю]',
};
const labels: Record<string, string> = {
  name: '(?:название|имя|под названием)',
  description: 'описание',
  kind: '(?:тип[а]?|вид[а]?|движ(?:ок|ке|ка)|с движком)',
  product_id: '(?:в продукте|продукт[ае]?)',
  owner_team_id: '(?:команд[ауые]|владелец)',
  contact: 'контакт',
  slug: 'slug',
  purpose: 'назначение',
};
function literal(value: string) {
  if (!value.trim() || /[\n«»“”"]/u.test(value)) clarify();
  return `[«“"]?${RegExp.escape(value)}[»”"]?`;
}
// Consume each grounded field with its label. Any unexplained condition or extra target blocks signing.
function take(text: string, pattern: string) {
  const re = new RegExp(`(?<![^\\s,])(?:${pattern})(?=[\\s,.!]|$)`, 'iu');
  if (!re.test(text)) clarify();
  return text.replace(re, ' ').trim();
}
function complete(text: string) {
  if (text.replace(/(?:^|\s)(?:и|у|для|в)(?=\s|$)|[\s,.!]/giu, '') !== '')
    clarify();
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
  async function exact(type: ObjectType, q: string, typed = true) {
    const found = await search(typed ? type : undefined, q);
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
    rest: string,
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
      if (newTeam) {
        rest = take(
          rest,
          `^создай\\s+команду\\s+${literal(newTeam)}\\s+и\\s+назначь\\s+(?:её|ее)\\s+(?:владельцем|командой)`,
        );
      } else {
        rest = take(
          rest,
          `^назначь\\s+(?:команду\\s+)?${literal(assignment.team)}`,
        );
      }
      desiredFields.owner_team = newTeam
        ? generatedSlug(newTeam)
        : (await exact('Team', assignment.team)).slug;
      if (newTeam && (await search('Team', newTeam)).total)
        clarify('Такая команда уже существует.');
    } else if (change.action === 'batch_patch') {
      const command = /^(?:укажи|измени|обнови|задай|установи)\s+/iu;
      if (!command.test(rest) || !Object.keys(change.fields).length) clarify();
      rest = rest.replace(command, '');
      for (const [key, value] of Object.entries(change.fields)) {
        if (
          key === 'slug' ||
          !Object.hasOwn(entityFieldsSchemas[type].shape, key)
        )
          clarify();
        rest = take(
          rest,
          `(?:${labels[key] ?? RegExp.escape(key)}|${RegExp.escape(key)})\\s+(?:на\\s+)?${literal(value)}`,
        );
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
    let explicitType = false;
    if (change.product) {
      rest = take(
        rest,
        `(?:всем\\s+сервисам|(?:у\\s+|для\\s+|владельцем\\s+)?всех\\s+сервисов)\\s+продукта\\s+${literal(change.product)}`,
      );
    } else {
      for (const name of named ?? []) rest = take(rest, literal(name));
      const plural: Record<ObjectType, string> = {
        Service: 'сервис(?:ам|ов|ы)',
        Host: '(?:сервер|хост)(?:ам|ов|ы)',
        Team: 'команд(?:ам|ы)?',
        Organization: 'организаци(?:ям|й|и)',
        Product: 'продукт(?:ам|ов|ы)',
        Repository: 'репозитори(?:ям|ев|и)',
        Hosting: 'площад(?:кам|ок|ки)',
        KubernetesCluster: '(?:kubernetes-)?кластер(?:ам|ов|ы)',
        DataResource: 'ресурс(?:ам|ов|ы) данных',
        ExternalSystem: 'внешн(?:им|их|ие) систем(?:ам|ы)?',
      };
      const typePhrase = new RegExp(
        `(?:^|\\s)(?:${plural[type]})(?=\\s|$)`,
        'iu',
      );
      explicitType = typePhrase.test(rest);
      rest = rest.replace(typePhrase, ' ');
    }
    complete(rest);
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
    else
      for (const name of named ?? [])
        targets.push(await exact(type, name, explicitType));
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
          text: message.text,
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
      confirmation: true,
    });
  }
  try {
    let rest = message.text.trim().replace(/^(?:пожалуйста,?\s+)/iu, '');
    if (/[?;\n]|(?:^|\s)(?:не|или|если|кроме|без|либо)(?=\s|$)/iu.test(rest))
      clarify();
    if (batch.success) return await prepareBatch(batch.data, rest);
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
      for (const [key, value] of Object.entries(supplied)) {
        rest = take(rest, literal(value));
        fields[key] = value;
      }
      Object.assign(fields, draft.fields);
    } else {
      const verb =
        action === 'create'
          ? /^(?:создай|добавь|заведи)\s+/iu
          : /^(?:укажи|измени|обнови|добавь|установи)\s+/iu;
      if (!verb.test(rest)) clarify();
      rest = rest.replace(verb, '');
      if (action === 'create') {
        if (target || relation) clarify();
        if (supplied.name) {
          rest = take(
            rest,
            `(?:${typeWords[type]}|${type})\\s+(?:под названием\\s+)?${literal(supplied.name)}`,
          );
          fields.name = supplied.name;
          delete supplied.name;
        } else rest = take(rest, `(?:${typeWords[type]}|${type})`);
      } else {
        if (!target) clarify();
        rest = take(rest, literal(target));
      }
      for (const [key, value] of Object.entries(supplied)) {
        rest = take(
          rest,
          `(?:${labels[key] ?? RegExp.escape(key)}|${RegExp.escape(key)})\\s+${literal(value)}`,
        );
        fields[key] = value;
      }
      if (relation) {
        if (type !== 'Service' || action !== 'patch') clarify();
        const attr =
          relation.required === undefined
            ? ''
            : relation.required
              ? 'обязательную\\s+'
              : 'необязательную\\s+';
        rest = take(
          rest,
          `(?:добавь\\s+)?${attr}связь\\s+с\\s+${literal(relation.target)}`,
        );
        if (relation.purpose)
          rest = take(
            rest,
            `(?:для|назначение)\\s+${literal(relation.purpose)}`,
          );
      }
    }
    // Unspecified purpose in an incomplete creation is never persisted as a field.
    if (
      action === 'create' &&
      !fields.name &&
      !draft &&
      /^для\s+[\p{L}\p{N} -]{1,100}$/iu.test(rest)
    )
      rest = '';
    complete(rest);
    const confirmed = z.record(z.string(), z.string()).parse(fields);
    for (const [key, value] of Object.entries(confirmed)) {
      if (Object.hasOwn(referenceTargets, key))
        fields[key] = (
          await exact(
            referenceTargets[key as keyof typeof referenceTargets],
            value,
          )
        ).id;
      if (key === 'kind' && value.toLowerCase() === 'postgresql')
        fields[key] = 'postgres';
    }
    const op = catalogMutation(type, action === 'create' ? 'create' : 'update');
    if (action === 'create') {
      const checked = op.schema.safeParse(fields);
      if (!checked.success) {
        const missing = checked.error.issues.flatMap((issue) =>
          typeof issue.path[0] === 'string' &&
          !Object.hasOwn(fields, issue.path[0])
            ? [issue.path[0]]
            : [],
        );
        if (!missing.length || draft)
          clarify('Проверь значения полей нового объекта.');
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
        confirmation: !!draft,
      });
    }
    if (!target) clarify();
    const opened = message.context.object;
    const requestedType = targetType(target.split(' ').slice(1).join(' '));
    const object = currentObject(target)
      ? opened &&
        opened.type === type &&
        entityPaths[type] === message.context.section &&
        (!requestedType || requestedType === type)
        ? opened
        : undefined
      : await exact(type, target, false);
    if (!object) clarify();
    const entry = entityTools.find((x) => x[0] === type);
    const card = entry
      ? await read(entityCard(entry), { id: object.id })
      : await read(hostingCard, { id: object.id });
    const previous = editableFields(type, card);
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
    op.schema.parse({
      ...previous,
      ...fields,
      id: card.id,
      expected_revision: card.revision,
    });
    return propose({
      operation: op.name,
      arguments: {
        id: card.id,
        expected_revision: card.revision,
        fields: z.record(z.string(), z.json()).parse(fields),
      },
      revisions: [{ type, id: card.id, revision: card.revision }],
      consequences: `Изменить «${card.name}»: ${JSON.stringify(confirmed)}${relation ? `, связь с «${relation.target}»` : ''}.`,
      confirmation: false,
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
