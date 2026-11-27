'use client';

import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Group,
  Modal,
  Paper,
  Stack,
  Text,
  TextInput,
  Tooltip,
  VisuallyHidden,
} from '@mantine/core';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { CopyIcon } from '@phosphor-icons/react/dist/ssr/Copy';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { getMcpKey } from '@/server/domain/mcp-keys';
import { generateMcpKey } from './actions';
import styles from './settings.module.css';

type KeyMetadata = Awaited<ReturnType<typeof getMcpKey>>;
const issuedAt = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Europe/Moscow',
});

export function KeySettings({ initialKey }: { initialKey: KeyMetadata }) {
  const [key, setKey] = useState(initialKey);
  const [token, setToken] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [failure, setFailure] = useState<{
    message: string;
    conflict?: boolean;
  } | null>(null);
  const [copyStatus, setCopyStatus] = useState<'copied' | 'error' | null>(null);
  const [pending, startTransition] = useTransition();
  const tokenInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (token) tokenInput.current?.focus();
  }, [token]);

  const generate = () => {
    setConfirm(false);
    setToken(null);
    setFailure(null);
    setCopyStatus(null);
    startTransition(async () => {
      try {
        const result = await generateMcpKey(key?.id ?? null);
        if (result.ok) {
          setKey(result.value.key);
          setToken(result.value.token);
        } else {
          setFailure({
            message: result.error.message,
            conflict: result.status === 409,
          });
        }
      } catch {
        setFailure({
          message:
            'Не удалось получить результат выпуска. Обновите страницу, чтобы проверить состояние ключа.',
        });
      }
    });
  };

  const copy = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('error');
      tokenInput.current?.focus();
      tokenInput.current?.select();
    }
  };

  return (
    <Paper p={{ base: 'md', sm: 'lg' }} radius="lg" className={styles.panel}>
      <Stack gap="md">
        <div>
          <Text fw={500}>{key ? 'Бессрочный ключ' : 'Ключ ещё не создан'}</Text>
          <Text size="sm" c="dimmed">
            {key
              ? `Выпущен ${issuedAt.format(new Date(key.created_at))} (МСК)`
              : 'Ключ будет бессрочным.'}
          </Text>
          {!token && (
            <Text size="sm" c="dimmed">
              Ключ показывается только один раз, при генерации.
            </Text>
          )}
        </div>
        {token && (
          <div>
            <TextInput
              ref={tokenInput}
              label="Новый ключ"
              description="Сохраните ключ сейчас. Повторно он не отобразится."
              inputWrapperOrder={['label', 'input', 'description']}
              value={token}
              readOnly
              autoComplete="off"
              spellCheck={false}
              classNames={{ input: styles.token }}
              onFocus={(event) => event.currentTarget.select()}
              rightSectionWidth="3rem"
              rightSectionPointerEvents="auto"
              rightSection={
                <Tooltip
                  label={
                    copyStatus === 'copied'
                      ? 'Ключ скопирован'
                      : 'Скопировать ключ'
                  }
                  events={{ hover: true, focus: true, touch: false }}
                >
                  <ActionIcon
                    type="button"
                    variant="subtle"
                    aria-label="Скопировать ключ"
                    onClick={copy}
                  >
                    {copyStatus === 'copied' ? (
                      <CheckIcon size={18} aria-hidden="true" />
                    ) : (
                      <CopyIcon size={18} aria-hidden="true" />
                    )}
                  </ActionIcon>
                </Tooltip>
              }
            />
            <VisuallyHidden role="status">
              {copyStatus === 'copied' ? 'Ключ скопирован' : ''}
            </VisuallyHidden>
            {copyStatus === 'error' && (
              <Text size="sm" c="var(--atlas-error)" role="alert">
                Не удалось скопировать ключ. Скопируйте выделенный текст
                вручную.
              </Text>
            )}
          </div>
        )}
        {failure && (
          <Alert color="red" title="Не удалось выпустить ключ" role="alert">
            {failure.message}
            {failure.conflict && (
              <div>
                <Anchor href="/settings/mcp">Обновить страницу</Anchor>
              </div>
            )}
          </Alert>
        )}
        <Group>
          <Button
            variant={key ? 'default' : 'filled'}
            loading={pending}
            disabled={failure?.conflict}
            onClick={() => (key ? setConfirm(true) : generate())}
          >
            {key ? 'Заменить ключ' : 'Создать ключ'}
          </Button>
        </Group>
        <VisuallyHidden role="status">
          {pending ? 'Выпускаем ключ…' : ''}
        </VisuallyHidden>
        <Text size="sm" c="dimmed">
          Подключение к MCP появится позже.
        </Text>
      </Stack>
      <Modal
        opened={confirm}
        onClose={() => setConfirm(false)}
        title="Заменить персональный ключ?"
        centered
        closeButtonProps={{ 'aria-label': 'Закрыть подтверждение замены' }}
      >
        <Stack>
          <Text>
            Предыдущий ключ станет недействителен. Новый ключ нужно будет
            сохранить заново.
          </Text>
          <Group justify="flex-end">
            <Button
              variant="default"
              onClick={() => setConfirm(false)}
              data-autofocus
            >
              Отмена
            </Button>
            <Button onClick={generate}>Заменить ключ</Button>
          </Group>
        </Stack>
      </Modal>
    </Paper>
  );
}
