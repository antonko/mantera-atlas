import { z } from 'zod';
import {
  entityFieldsSchemas,
  type ObjectType,
  objectTypeSchema,
} from '@/server/domain/catalog-schema';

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

export function extractFieldEdit(candidate: unknown) {
  const parsed = z
    .object({
      action: z.literal('update'),
      target: z.string().min(1).max(250),
      field: z.string(),
      fieldText: z.string().optional(),
      value: z.string().min(1).max(4000),
    })
    .safeParse(candidate);
  if (!parsed.success) return;
  const { target, field, fieldText, value } = parsed.data;
  if (
    !fieldKeys.has(field) ||
    field === 'needs_attention' ||
    (fieldText &&
      (aliases[fieldText.toLowerCase()] ?? fieldText.toLowerCase()) !== field)
  )
    return;
  return { ...parseTarget(target), field, value };
}

export function fieldValue(
  type: ObjectType,
  { field, value }: NonNullable<Awaited<ReturnType<typeof extractFieldEdit>>>,
) {
  const fields: Record<string, z.ZodType> = entityFieldsSchemas[type].shape;
  if (!Object.hasOwn(fields, field)) return;
  const schema = fields[field];
  const parsed = schema.safeParse(value);
  if (parsed.success) return value;
  const scalar = { да: true, нет: false, true: true, false: false, null: null };
  const key = value.toLocaleLowerCase('ru') as keyof typeof scalar;
  const candidate = Object.hasOwn(scalar, key)
    ? scalar[key]
    : /^-?\d+(?:\.\d+)?$/u.test(value)
      ? Number(value)
      : undefined;
  return candidate !== undefined && schema.safeParse(candidate).success
    ? candidate
    : undefined;
}
