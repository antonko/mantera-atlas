'use client';
import {
  Alert,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
} from '@mantine/core';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { saveEntity } from '@/app/catalog/actions';
import type { RelationOptions } from '@/server/domain/catalog';
import { configurations, type Service } from '@/server/domain/catalog-schema';
import { environmentLabel } from './list-context';

const Review = dynamic(() =>
  import('../hostings/entity-editor').then((m) => m.EditEntityRelations),
);
export function EnvironmentPicker({
  options,
  value,
  service,
  canEdit,
}: {
  options: RelationOptions;
  value: string;
  service?: Service;
  canEdit?: boolean;
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<'add' | 'remove' | 'copy'>();
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const codes = service
    ? configurations(service).map((c) => c.environment)
    : null;
  const choices = options.map((o) => ({
    value: o.slug,
    label: environmentLabel(o),
  }));
  const available = choices.filter((o) => !codes || codes.includes(o.value));
  const free = choices.filter((o) => !codes?.includes(o.value));
  function close() {
    setDialog(undefined);
    setError('');
    setCode(null);
  }
  function navigate(next: string) {
    const url = new URL(window.location.href);
    url.searchParams.set('env', next);
    if (dialog === 'remove')
      router.replace(url.pathname + url.search, { scroll: false });
    else router.push(url.pathname + url.search, { scroll: false });
    if (dialog) router.refresh();
    close();
  }
  async function save() {
    if (!service || busy) return;
    const remove = dialog === 'remove';
    if (!remove && !code) return;
    setBusy(true);
    try {
      const selected = remove ? service.environment : (code ?? value);
      const result = await saveEntity('Service', service.id, {
        name: service.name,
        environment: selected,
        expected_revision: service.revision,
        remove_environment: remove,
      });
      if (result.ok && 'environment' in result.value)
        navigate(remove ? result.value.environment : selected);
      else if (!result.ok)
        setError(result.error.issues?.[0]?.message ?? result.error.message);
    } catch {
      setError('Не удалось сохранить окружение. Повторите попытку.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Group gap="sm" mb="md" align="center">
      <Select
        aria-label="Окружение"
        searchable
        allowDeselect={false}
        w={220}
        maw="100%"
        data={available}
        value={value}
        onChange={(v) => {
          if (v) navigate(v);
        }}
      />
      {canEdit && service && (
        <>
          <Button variant="light" onClick={() => setDialog('add')}>
            Добавить окружение
          </Button>
          {available.length > 1 && (
            <Button
              variant="subtle"
              color="red"
              onClick={() => setDialog('remove')}
            >
              Убрать окружение
            </Button>
          )}
          <Modal
            opened={dialog === 'add' || dialog === 'remove'}
            onClose={() => {
              if (!busy) close();
            }}
            title={
              dialog === 'remove'
                ? 'Убрать окружение из сервиса'
                : 'Добавить окружение'
            }
          >
            <Stack>
              {dialog === 'remove' ? (
                <>
                  <Text>
                    Конфигурация «{value}» сервиса «{service.name}», её связи и
                    ключи будут удалены. Запись справочника останется.
                  </Text>
                  <Group justify="end">
                    <Button variant="default" disabled={busy} onClick={close}>
                      Отмена
                    </Button>
                    <Button color="red" loading={busy} onClick={save}>
                      Убрать
                    </Button>
                  </Group>
                </>
              ) : (
                <>
                  {free.length ? (
                    <Select
                      label="Новое окружение"
                      searchable
                      data={free}
                      value={code}
                      onChange={setCode}
                      placeholder="Выберите из справочника"
                    />
                  ) : (
                    <Text>Все доступные окружения уже добавлены.</Text>
                  )}
                  <Link href="/environments">Справочник окружений</Link>
                  {free.length > 0 && (
                    <>
                      <Text size="sm">
                        Можно начать с пустой конфигурации или скопировать стек,
                        ссылки и связи из «{service.environment}». Перед
                        сохранением проверьте цели зависимостей. Уникальные
                        ключи не копируются.
                      </Text>
                      <Group>
                        <Button disabled={!code} loading={busy} onClick={save}>
                          Создать пустое
                        </Button>
                        <Button
                          variant="default"
                          disabled={!code || busy}
                          onClick={() => setDialog('copy')}
                        >
                          Скопировать и проверить
                        </Button>
                      </Group>
                    </>
                  )}
                </>
              )}
              {error && (
                <Alert color="red" role="alert">
                  {error}
                </Alert>
              )}
            </Stack>
          </Modal>
          {dialog === 'copy' && code && (
            <Review
              copying
              type="Service"
              initial={{ ...service, environment: code }}
              onClose={close}
              onUpdate={() => navigate(code)}
            />
          )}
        </>
      )}
    </Group>
  );
}
