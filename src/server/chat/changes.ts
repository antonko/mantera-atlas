import { z } from 'zod';
import { fieldLabels } from '@/catalog-field-labels';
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
  configurations,
  entityFieldsSchemas,
  entityLabels,
  entityPaths,
  type ObjectType,
  objectTypeSchema,
  selectEnvironment,
  serviceRelations,
} from '@/server/domain/catalog-schema';
import { validationCorrections } from '@/server/domain/validation';
import { signDraft, validDraft } from './proposal';

const fieldsSchema = z.record(z.string(), z.json());
type ProposalSection = Exclude<ChatProposal['consequences'], string>[number];

const previewLabels: Record<string, string> = {
  ...fieldLabels,
  repository: 'Репозиторий',
  repository_id: 'Репозиторий',
  host: 'Сервер',
  kubernetes_cluster: 'Kubernetes-кластер',
  data_resource: 'Ресурс данных',
  data_resource_id: 'Ресурс данных',
  external_system: 'Внешняя система',
  external_system_id: 'Внешняя система',
  depends_on_service: 'Сервис',
  depends_on_service_id: 'Сервис',
  required: 'Обязательная связь',
  purpose: 'Назначение',
  protocol: 'Протокол',
  runtime: 'Среда выполнения',
  version: 'Версия',
};

function fieldLabel(key: string) {
  if (Object.hasOwn(previewLabels, key)) return previewLabels[key];
  if (Object.hasOwn(referenceTargets, `${key}_id`))
    return previewLabels[`${key}_id`] ?? key;
  return key;
}

function displayValue(value: unknown): string {
  if (value == null || value === '') return 'Не задано';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (Array.isArray(value))
    return value.map(displayValue).join('\n\n') || 'Нет элементов';
  if (typeof value === 'object')
    return (
      Object.entries(value)
        .map(([key, item]) => `${fieldLabel(key)}: ${displayValue(item)}`)
        .join('\n') || 'Не задано'
    );
  return String(value);
}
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
  'Подготовить предложение на подтверждение. Для создания или правки передай {action:"create"|"patch",type, target?, fields, relation?}. type — тип Atlas, target для patch — UUID, slug, точное имя или current для открытой карточки. fields — ключи доменной схемы с JSON-значениями, для ссылок *_id допустимо также точное имя или slug. relation={field,target,required?,purpose?} добавляет или меняет связь сервиса. Для снятия связей передай итоговое значение поля, прочитав текущие связи и сохранив остальные. Для черновика создания передай только недостающие поля. Для групп доступны {action:"batch_patch",type,targets? или product?,fields}, {action:"assign_owner",team,product? или services?,createTeam?} и {action:"apply_changes",desired:{objects:[...]}} в формате plan_changes. Для архивации, возврата и отката передай {action:"archive"|"restore"|"revert",type,target,target_revision?}, для revert обязательна целевая версия. Физическое удаление недоступно. Объясни это и предложи архивирование, если пользователь просит удалить объект навсегда. Архивирование удаляет входящие и исходящие связи после подтверждения. Восстановление не возвращает их.';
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
  const opened =
    message.context.object &&
    message.context.section === entityPaths[message.context.object.type]
      ? message.context.object
      : undefined;
  async function search(type: ObjectType | undefined, q: string) {
    return read(catalogSearch, {
      q,
      object_type: type,
      exact: true,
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
    const useContext =
      opened?.type === 'Service' &&
      type === 'Service' &&
      opened.environment &&
      !desiredFields.environment &&
      targets.some((target) => target.id === opened.id);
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
        fields:
          useContext && target.id === opened.id
            ? { ...desiredFields, environment: opened.environment }
            : desiredFields,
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
          ...(useContext && { context: message.context }),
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
    const references = new Map<string, string>();
    for (const [key, value] of Object.entries(confirmed)) {
      if (typeof value === 'string' && Object.hasOwn(referenceTargets, key)) {
        const found = await exact(
          referenceTargets[key as keyof typeof referenceTargets],
          value,
        );
        fields[key] = found.id;
        references.set(found.id, `«${found.name}» (${found.slug})`);
      }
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
      const values: Record<string, unknown> = checked.data;
      const slug = values.slug ?? generatedSlug(String(values.name));
      for (const q of new Set([String(values.name), String(slug)])) {
        if ((await search(type, q)).total)
          clarify('Объект с таким названием или slug уже существует.');
      }
      return propose({
        operation: op.name,
        arguments: z.record(z.string(), z.json()).parse(fields),
        revisions: [],
        consequences: [
          {
            title: `${entityLabels[type]} · создание`,
            rows: Object.keys({ ...confirmed, slug }).map((key) => ({
              field: fieldLabel(key),
              after: displayValue(
                Object.hasOwn(referenceTargets, key)
                  ? (references.get(String(values[key])) ?? values[key])
                  : key === 'slug'
                    ? slug
                    : values[key],
              ),
            })),
          },
        ],
      });
    }
    if (!target) clarify();
    const object =
      target === 'current'
        ? opened?.type === type
          ? opened
          : undefined
        : await exact(type, target);
    if (!object) clarify();
    const entry = entityTools.find((x) => x[0] === type);
    const card = entry
      ? await read(entityCard(entry), { id: object.id })
      : await read(hostingCard, { id: object.id });
    const environment =
      fields.environment ??
      (opened?.type === type && opened.id === object.id
        ? opened.environment
        : undefined);
    let selected = card;
    if ('product_id' in card && typeof environment === 'string') {
      if (!configurations(card).some((c) => c.environment === environment))
        clarify('У сервиса нет выбранного окружения.');
      selected = selectEnvironment(card, environment);
    }
    const previous = editableFields(type, selected);
    let relationTarget: { id: string; label: string } | undefined;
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
      relationTarget = { id: item.id, label: `«${item.name}» (${item.slug})` };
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
    const values: Record<string, unknown> = checked.data;
    const rows: ProposalSection['rows'] = [];
    for (const key of Object.keys(fields)) {
      if (key === 'environment') continue;
      const before = previous[key];
      const after = values[key];
      const isReference = Object.hasOwn(referenceTargets, key);
      if (
        typeof before === 'string' &&
        isReference &&
        !references.has(before)
      ) {
        const { items } = await search(
          referenceTargets[key as keyof typeof referenceTargets],
          before,
        );
        const found = items.find((item) => item.id === before);
        if (found) references.set(before, `«${found.name}» (${found.slug})`);
      }
      if (relation && relationTarget && key === relation.field) {
        const { key: targetKey } =
          serviceRelations[relation.field as keyof typeof serviceRelations];
        const { id, label } = relationTarget;
        function selected(value: unknown) {
          const item = z
            .array(fieldsSchema)
            .parse(value)
            .find((row) => row[targetKey] === id);
          if (!item) return 'Нет связи';
          const attributes = Object.fromEntries(
            Object.entries(item).filter(([field]) => field !== targetKey),
          );
          return Object.keys(attributes).length
            ? `${label}\n${displayValue(attributes)}`
            : label;
        }
        rows.push({
          field: fieldLabel(key),
          before: selected(before),
          after: selected(after),
        });
      } else {
        rows.push({
          field: fieldLabel(key),
          before: displayValue(
            isReference ? (references.get(String(before)) ?? before) : before,
          ),
          after: displayValue(
            isReference ? (references.get(String(after)) ?? after) : after,
          ),
        });
      }
    }
    const scope = 'product_id' in selected ? selected.environment : undefined;
    if (scope) fields.environment = scope;
    return propose({
      operation: op.name,
      arguments: {
        id: card.id,
        expected_revision: card.revision,
        fields: z.record(z.string(), z.json()).parse(fields),
      },
      revisions: [{ type, id: card.id, revision: card.revision }],
      consequences: [
        {
          title: `${entityLabels[type]} · «${card.name}» (${card.slug})${scope ? ` · ${scope}` : ''}`,
          rows,
        },
      ],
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
): ProposalSection[] {
  return changes.map((change) => {
    const action = {
      create: 'создание',
      update: 'изменение',
      unchanged: 'без изменений',
    }[change.action];
    return {
      title: `${entityLabels[change.object_type]} · ${change.slug}${change.environment ? ` · ${change.environment}` : ''} · ${action}`,
      rows: Object.entries(change.fields).map(([key, diff]) => ({
        field: fieldLabel(key),
        ...(change.action !== 'create' && {
          before: displayValue(diff.before),
        }),
        after: displayValue(diff.after),
      })),
    };
  });
}
