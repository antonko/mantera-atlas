import { Stack, Text } from '@mantine/core';
import { fieldLabels } from '@/catalog-field-labels';
import styles from './hostings.module.css';
import { hostingKindLabels } from './labels';

function show(field: string, value: unknown) {
  if (
    field === 'hosting_kind' &&
    (value === 'cloud-rental' || value === 'owned')
  )
    return hostingKindLabels[value];
  return value == null
    ? '—'
    : typeof value === 'boolean'
      ? value
        ? 'Да'
        : 'Нет'
      : typeof value === 'string'
        ? value
        : JSON.stringify(value, null, 2);
}
export function SnapshotDiff({
  before,
  after,
  fields,
}: {
  before: object | null;
  after: object;
  fields: string[];
}) {
  return (
    <Stack gap="md">
      {fields.length === 0 && (
        <Text size="sm" c="dimmed">
          Нет изменений для отображения.
        </Text>
      )}
      {fields.map((field) => (
        <div key={field}>
          <Text fw={500} size="sm">
            {fieldLabels[field] ?? field}
          </Text>
          <div className={styles.diff}>
            <div className={styles.diffBefore}>
              <Text size="xs" fw={600}>
                − До
              </Text>
              <pre className={styles.pre}>
                {show(
                  field,
                  before ? (before as Record<string, unknown>)[field] : null,
                )}
              </pre>
            </div>
            <div className={styles.diffAfter}>
              <Text size="xs" fw={600}>
                + После
              </Text>
              <pre className={styles.pre}>
                {show(field, (after as Record<string, unknown>)[field])}
              </pre>
            </div>
          </div>
        </div>
      ))}
    </Stack>
  );
}
