'use client';

import {
  Alert,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { notifications } from '@mantine/notifications';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { InfoIcon } from '@phosphor-icons/react/dist/ssr/Info';
import { useState } from 'react';
import styles from './demos.module.css';

const initialValues = {
  name: '',
  slug: '',
  kind: 'Service',
  environment: 'dev',
  description: '',
  comment: '',
};

export function FormDemo() {
  const [result, setResult] = useState<typeof initialValues | null>(null);
  const [checked, setChecked] = useState(false);
  // shortcut: локальные правила относятся только к демо, заменить общими Zod-схемами при реализации предметных форм.
  const form = useForm({
    initialValues,
    onValuesChange: () => setChecked(false),
    validateInputOnBlur: true,
    validate: {
      name: (value) =>
        value.trim().length < 2 || value.trim().length > 100
          ? 'Название должно содержать от 2 до 100 символов'
          : null,
      slug: (value) =>
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) ||
        value.length < 2 ||
        value.length > 64
          ? 'От 2 до 64 символов: строчные латинские буквы, цифры и дефисы между частями'
          : null,
      kind: (value) =>
        ['Service', 'Product', 'Deployment'].includes(value)
          ? null
          : 'Выберите тип',
      environment: (value) =>
        ['dev', 'stage', 'prod'].includes(value) ? null : 'Выберите окружение',
      description: (value) =>
        value.length > 1000 ? 'Не больше 1000 символов' : null,
      comment: (value) =>
        value.length > 200 ? 'Не больше 200 символов' : null,
    },
  });

  const closeResult = () => {
    setResult(null);
    notifications.show({
      color: 'green',
      title: 'Демо: проверка пройдена',
      message: 'Объект не сохранён в каталоге.',
      icon: <CheckCircleIcon size={20} aria-hidden="true" />,
    });
  };

  return (
    <div className={styles.formLayout}>
      <section className={styles.formCard} aria-labelledby="form-title">
        <form
          noValidate
          onSubmit={form.onSubmit(
            (values) => {
              setResult({ ...values, name: values.name.trim() });
              setChecked(true);
            },
            (errors) => {
              requestAnimationFrame(() =>
                form.getInputNode(Object.keys(errors)[0])?.focus(),
              );
            },
          )}
        >
          <Title order={2} id="form-title" size="h3">
            Основные сведения
          </Title>
          <Text c="dimmed" size="sm" mt="xs" mb="xl">
            Пример формы объекта. Поля со звёздочкой обязательны.
          </Text>
          <div className={styles.fields}>
            <TextInput
              label="Название"
              placeholder="Например, Сервис бронирования"
              required
              maxLength={100}
              {...form.getInputProps('name')}
            />
            <TextInput
              label="Технический идентификатор"
              placeholder="booking-api"
              required
              maxLength={64}
              {...form.getInputProps('slug')}
            />
            <Select
              label="Тип объекта"
              data={['Product', 'Service', 'Deployment']}
              allowDeselect={false}
              required
              {...form.getInputProps('kind')}
            />
            <Select
              label="Окружение"
              data={['dev', 'stage', 'prod']}
              allowDeselect={false}
              required
              {...form.getInputProps('environment')}
            />
          </div>
          <Text size="sm" c="dimmed" mt="sm">
            Идентификатор: строчные латинские буквы, цифры и дефисы, например
            booking-api.
          </Text>
          <Textarea
            label="Описание"
            placeholder="Для чего нужен объект и как он связан с остальной системой"
            minRows={4}
            autosize
            maxRows={8}
            maxLength={1000}
            mt="lg"
            {...form.getInputProps('description')}
          />
          <div className={styles.formDivider} />
          <Title order={3}>Контекст изменения</Title>
          <TextInput
            label="Комментарий"
            description="Необязательный комментарий, до 200 символов"
            placeholder="Например, первичное описание сервиса"
            maxLength={200}
            mt="md"
            {...form.getInputProps('comment')}
          />
          <Group className={styles.formActions} justify="space-between">
            <Text size="sm" c="dimmed">
              {form.isDirty() ? 'Есть изменения в демо' : 'Заполните пример'}
            </Text>
            <Group gap="sm">
              <Button
                variant="default"
                type="button"
                onClick={() => {
                  form.reset();
                  setChecked(false);
                }}
              >
                Сбросить
              </Button>
              <Button type="submit">Проверить форму</Button>
            </Group>
          </Group>
          {checked && (
            <Text role="status" size="sm" mt="md">
              Проверка демо пройдена. Объект не сохранён в каталоге.
            </Text>
          )}
        </form>
      </section>
      <aside className={styles.formAside}>
        <Alert
          title="Это демонстрация"
          icon={<InfoIcon size={20} aria-hidden="true" />}
          color="gray"
          variant="light"
        >
          Данные остаются только на этой странице. Проверка покажет результат,
          но не создаст объект. При уходе значения будут сброшены.
        </Alert>
        <Stack gap="sm" mt="xl">
          <Title order={3}>Что можно проверить</Title>
          <Text size="sm" c="dimmed">
            Обязательные поля, подсказки, ошибки ввода, выбор окружения и диалог
            результата.
          </Text>
          <Text size="sm" c="dimmed">
            Попробуйте длинное русское название или идентификатор с пробелом.
          </Text>
        </Stack>
      </aside>
      <Modal
        opened={result !== null}
        onClose={closeResult}
        title="Результат проверки демо"
        size="lg"
      >
        <Stack gap="md">
          <Text>Проверка пройдена. Объект не сохранён в каталоге.</Text>
          {result && (
            <dl className={styles.result}>
              {Object.entries({
                Название: result.name,
                Идентификатор: result.slug,
                Тип: result.kind,
                Окружение: result.environment,
                Описание: result.description || 'Не указано',
                Комментарий: result.comment || 'Не указан',
              }).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <Button onClick={closeResult}>Вернуться к форме</Button>
        </Stack>
      </Modal>
    </div>
  );
}
