import type { z } from 'zod';
import {
  entityFieldsSchemas,
  type ObjectType,
  objectTypeSchema,
} from '@/server/domain/catalog-schema';
import { chatModel } from './model';

const prefix = '(?:пожалуйста,?\\s+)?(?:можешь\\s+)?';
const verbs =
  'измени(?:ть)?|поменяй|поменять|обнови(?:ть)?|установи(?:ть)?|задай|задать|замени(?:ть)?';
const rename = 'переименуй|переименовать';
export const fieldCommand = new RegExp(
  `^${prefix}(?:${verbs}|${rename})\\s+`,
  'iu',
);
const types: [RegExp, ObjectType][] = [
  [/^продукт(?:а|у)?$/iu, 'Product'],
  [/^сервис(?:а|у)?$/iu, 'Service'],
  [/^команд[ауые]?$/iu, 'Team'],
  [/^организаци[яиюей]$/iu, 'Organization'],
  [/^площадк[ауие]$/iu, 'Hosting'],
  [/^(?:сервер|хост)(?:а|у)?$/iu, 'Host'],
  [/^репозитори(?:й|я|ю)$/iu, 'Repository'],
  [/^(?:kubernetes-)?кластер(?:а|у)?$/iu, 'KubernetesCluster'],
  [/^ресурс(?:а|у)? данных$/iu, 'DataResource'],
  [/^внешн(?:яя|юю|ей) систем[ауы]$/iu, 'ExternalSystem'],
];
const aliases: Record<string, string> = {
  название: 'name',
  имя: 'name',
  наименование: 'name',
  описание: 'description',
  контакт: 'contact',
  состояние: 'lifecycle',
  статус: 'lifecycle',
  критичность: 'criticality',
  'ссылка на мониторинг': 'monitoring_url',
  'ссылка на метрики': 'metrics_url',
  'ссылка на логи': 'logs_url',
  'ссылка на отслеживание ошибок': 'error_tracking_url',
  'основная ветка': 'default_branch',
  'веб-доступ': 'web_exposure',
  провайдер: 'provider',
  вид: 'kind',
  'пояснение к отметке': 'attention_note',
};
const fieldKeys = new Set(
  Object.values(entityFieldsSchemas).flatMap(({ shape }) => Object.keys(shape)),
);
const fieldHints = [...fieldKeys]
  .map((key) => {
    const labels = Object.entries(aliases)
      .filter(([, field]) => field === key)
      .map(([label]) => label);
    return labels.length ? `${key} (${labels.join(', ')})` : key;
  })
  .join('; ');
export function targetType(label: string) {
  const canonical = objectTypeSchema.safeParse(label);
  return canonical.success
    ? canonical.data
    : types.find(([pattern]) => pattern.test(label))?.[1];
}

export function currentObject(raw: string) {
  const label = /^(?:этот|эту|это|этому|этого|этой)\s+(.+)$/iu.exec(raw)?.[1];
  return (
    !!label &&
    (targetType(label) !== undefined || /^объект(?:а|у)?$/iu.test(label))
  );
}

function parseTarget(raw: string) {
  for (const pattern of [/^(\S+\s+\S+)\s+(\S.*)$/u, /^(\S+)\s+(\S.*)$/u]) {
    const match = pattern.exec(raw);
    if (!match) continue;
    const type = targetType(match[1]);
    if (type) return { target: match[2], type };
  }
  return { target: raw, type: undefined };
}

export async function extractFieldEdit(text: string, signal?: AbortSignal) {
  const selected = await chatModel().selectField(text, fieldHints, signal);
  if (!selected) return;
  const { target, field, fieldText, value } = selected;
  if (
    !fieldKeys.has(field) ||
    field === 'needs_attention' ||
    /\[скрыто\]/u.test(text)
  )
    return;

  const separator =
    '(?:\\s*[,—:=]\\s*(?:(?:пусть\\s*будет)\\s+)?|\\s+(?:на|в|пусть\\s*будет)\\s+)';
  const literalTarget = RegExp.escape(target);
  let command: string;
  if (fieldText) {
    const key = fieldText.toLocaleLowerCase('ru');
    if ((aliases[key] ?? key) !== field) return;
    const literalField = RegExp.escape(fieldText);
    command = `(?:${verbs})\\s+(?:${literalField}\\s+(?:у\\s+)?${literalTarget}|(?:у\\s+)?${literalTarget}[, ]+${literalField})`;
  } else {
    if (field !== 'name') return;
    command = `(?:${rename})\\s+${literalTarget}`;
  }
  const beginning = new RegExp(`^${prefix}${command}${separator}`, 'iu').exec(
    text,
  );
  if (!beginning) return;
  const tail = text.slice(beginning[0].length).trim();
  const quoted = [
    ['«', '»'],
    ['“', '”'],
    ['"', '"'],
  ].some(
    ([open, close]) =>
      !value.includes(open) &&
      !value.includes(close) &&
      [tail, tail.replace(/[.!]$/u, '')].includes(`${open}${value}${close}`),
  );
  if (
    !quoted &&
    ((tail !== value && tail.replace(/[.!]$/u, '') !== value) ||
      /[;\r\n]|\s(?:или|либо)\s|[«»“”"]/iu.test(tail) ||
      /(?:,\s*|\s)(?:и|а|затем)\s+\S.{0,50}?\s(?:на|пусть\s*будет)\s/iu.test(
        tail,
      ) ||
      new RegExp(
        `(?:^|[\\s,])(?:${verbs}|${rename}|архивируй|откати|создай)(?:\\s|$)`,
        'iu',
      ).test(tail))
  )
    return;
  return { ...parseTarget(target), field, value, quoted };
}

export function fieldValue(
  type: ObjectType,
  {
    field,
    value,
    quoted,
  }: NonNullable<Awaited<ReturnType<typeof extractFieldEdit>>>,
) {
  const fields: Record<string, z.ZodType> = entityFieldsSchemas[type].shape;
  if (!Object.hasOwn(fields, field)) return;
  const schema = fields[field];
  const parsed = schema.safeParse(value);
  if (parsed.success) return value;
  const scalar = { да: true, нет: false, true: true, false: false, null: null };
  const key = value.toLocaleLowerCase('ru') as keyof typeof scalar;
  const candidate =
    !quoted && Object.hasOwn(scalar, key)
      ? scalar[key]
      : !quoted && /^-?\d+(?:\.\d+)?$/u.test(value)
        ? Number(value)
        : undefined;
  return candidate !== undefined && schema.safeParse(candidate).success
    ? candidate
    : undefined;
}
