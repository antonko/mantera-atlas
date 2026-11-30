'use client';

import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Drawer,
  Group,
  Stack,
  Table,
  Text,
  Textarea,
} from '@mantine/core';
import { useDisclosure, useReducedMotion } from '@mantine/hooks';
import { ArrowUpIcon } from '@phosphor-icons/react/dist/ssr/ArrowUp';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { ChatCircleTextIcon } from '@phosphor-icons/react/dist/ssr/ChatCircleText';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  type ChatContext,
  type ChatProposal,
  type ChatRequest,
  type ChatResponse,
  chatResponse,
  chatStreamFrame,
  chatStreamType,
} from '@/chat/contract';
import { MarkdownContent } from '@/components/ui/markdown';
import styles from './chat-panel.module.css';

type Turn = {
  id: string;
  text: string;
  location: string;
  result?: ChatResponse;
  preview?: string;
  pending?: { kind: 'execute' | 'cancel'; proposal: ChatProposal };
  consequence?: ChatProposal['consequences'];
  changedPlan?: boolean;
};
type Props = { session: string; context: ChatContext; location: string };
type DecisionMode = 'initial' | 'status' | 'retry';

function ProposalPreview({
  consequences,
  saved,
}: {
  consequences: ChatProposal['consequences'];
  saved?: boolean;
}) {
  if (typeof consequences === 'string')
    return <Text className={styles.text}>{consequences}</Text>;

  return (
    <Stack gap="xs">
      {consequences.map(({ title, rows }) => {
        if (!rows.length)
          return (
            <Text className={styles.text} key={title}>
              {title}
            </Text>
          );
        const comparison = rows.some((row) => row.before !== undefined);
        return (
          <Table
            key={title}
            className={styles.proposal}
            withTableBorder
            captionSide="top"
            verticalSpacing="xs"
            horizontalSpacing="xs"
          >
            <Table.Caption>{title}</Table.Caption>
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col">Поле</Table.Th>
                {comparison && <Table.Th scope="col">Было</Table.Th>}
                <Table.Th scope="col">
                  {comparison ? (saved ? 'Стало' : 'Станет') : 'Значение'}
                </Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map(({ field, before, after }) => (
                <Table.Tr key={field}>
                  <Table.Th scope="row">{field}</Table.Th>
                  {comparison && <Table.Td>{before}</Table.Td>}
                  <Table.Td>{after}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        );
      })}
    </Stack>
  );
}

export function ChatPanel({ session, context, location }: Props) {
  const [opened, { open, close }] = useDisclosure(false);
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [expired, setExpired] = useState(false);
  const [renewal, setRenewal] = useState<{
    open: () => void;
    cancel: () => void;
  }>();
  const active = useRef<AbortController>(null);
  const dialogue = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const router = useRouter();
  const reduced = useReducedMotion();

  const clear = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setTurns([]);
    setText('');
  }, []);

  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (event.persisted) clear();
    }
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', restore);
    window.addEventListener('atlas:logout', clear);
    return () => {
      active.current?.abort();
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('atlas:logout', clear);
    };
  }, [clear]);

  const scrollToEnd = useCallback(() => {
    const element = dialogue.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, []);
  const attachDialogue = useCallback(
    (element: HTMLDivElement | null) => {
      dialogue.current = element;
      scrollToEnd();
    },
    [scrollToEnd],
  );
  useLayoutEffect(() => {
    if (opened && turns.length) scrollToEnd();
  }, [opened, turns, scrollToEnd]);

  const busy = turns.some((turn) => !turn.result);
  function update(id: string, patch: Partial<Turn>) {
    setTurns((current) =>
      current.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)),
    );
  }

  function expire(): never {
    setExpired(true);
    setTurns([]);
    setText('');
    active.current?.abort();
    throw new Error('CHAT_SESSION_EXPIRED');
  }

  async function exchange(
    body: ChatRequest,
    signal: AbortSignal,
    preview?: (text: string) => void,
  ): Promise<ChatResponse> {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(preview && { Accept: chatStreamType }),
      },
      body: JSON.stringify(body),
      signal,
      cache: 'no-store',
    });
    signal.throwIfAborted();
    if (response.headers.get('content-type')?.startsWith(chatStreamType)) {
      const reader = response.body
        ?.pipeThrough(new TextDecoderStream())
        .getReader();
      if (!reader) throw new Error('CHAT_STREAM_MISSING');
      let buffer = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          signal.throwIfAborted();
          if (done) throw new Error('CHAT_STREAM_INCOMPLETE');
          buffer += value;
          let end = buffer.indexOf('\n');
          while (end >= 0) {
            const frame = chatStreamFrame.parse(
              JSON.parse(buffer.slice(0, end)),
            );
            buffer = buffer.slice(end + 1);
            if (frame.kind === 'expired') expire();
            if (frame.kind === 'result') return frame.result;
            if (frame.kind === 'preview') preview?.(frame.text);
            end = buffer.indexOf('\n');
          }
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
    }
    if (body.kind !== 'message' && response.status >= 500)
      throw new Error('CHAT_RESULT_UNAVAILABLE');
    const result = chatResponse.parse(await response.json());
    signal.throwIfAborted();
    if (response.status === 401 && result.kind !== 'refresh_required') expire();
    return result;
  }

  async function request(
    body: ChatRequest,
    signal: AbortSignal,
    preview?: (text: string) => void,
  ): Promise<ChatResponse> {
    const result = await exchange(body, signal, preview);
    if (result.kind !== 'refresh_required') return result;
    if (body.kind === 'execute' || body.kind === 'cancel')
      throw new Error('CHAT_RESULT_UNAVAILABLE');

    signal.throwIfAborted();
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const resume = () => resolve(true);
    const cancel = () => resolve(false);
    const actions = {
      open: () => window.addEventListener('focus', resume, { once: true }),
      cancel,
    };
    signal.addEventListener('abort', cancel, { once: true });
    setRenewal(actions);
    const retry = await promise.finally(() => {
      window.removeEventListener('focus', resume);
      signal.removeEventListener('abort', cancel);
      setRenewal((current) => (current === actions ? undefined : current));
    });
    signal.throwIfAborted();
    if (retry) {
      const renewed = await exchange(body, signal, preview);
      if (renewed.kind !== 'refresh_required') return renewed;
    }
    if (body.kind === 'status') throw new Error('CHAT_RESULT_UNAVAILABLE');
    return {
      kind: 'read_error',
      text: 'Доступ пока не подтверждён. Повтори сообщение после входа в Atlas.',
    };
  }

  async function reconcile(id: string, signal: AbortSignal) {
    try {
      return await request({ kind: 'status', id, session }, signal);
    } catch {
      return undefined;
    }
  }

  async function decide(
    id: string,
    pending: NonNullable<Turn['pending']>,
    controller: AbortController,
    mode: DecisionMode,
  ) {
    const { signal } = controller;
    update(id, {
      pending,
      result: undefined,
      consequence: pending.proposal.consequences,
    });
    let receipt =
      mode === 'initial'
        ? undefined
        : await reconcile(pending.proposal.id, signal);
    if (
      mode === 'initial' ||
      (mode === 'retry' && receipt?.kind === 'unknown')
    ) {
      try {
        receipt = await request(
          { id: pending.proposal.id, session, ...pending },
          signal,
        );
      } catch {
        if (!signal.aborted)
          receipt = await reconcile(pending.proposal.id, signal);
      }
    }
    if (signal.aborted) return;
    const result = receipt ?? { kind: 'unknown' };
    if (result.kind === 'saved') {
      window.dispatchEvent(new Event('atlas:chat-saved'));
      router.refresh();
    }
    update(id, {
      result,
      changedPlan: result.kind === 'proposal',
      pending: result.kind === 'unknown' ? pending : undefined,
    });
  }

  async function resolve(
    id: string,
    pending: NonNullable<Turn['pending']>,
    mode: DecisionMode = 'initial',
  ) {
    if (active.current || expired) return;
    const controller = new AbortController();
    active.current = controller;
    try {
      await decide(id, pending, controller, mode);
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim() || active.current || expired) return;
    const id = crypto.randomUUID();
    const controller = new AbortController();
    active.current = controller;
    const last = turns.at(-1);
    const draft =
      last?.result?.kind === 'clarification' ? last.result.draft : undefined;
    const history = turns.slice(-3).flatMap((turn) => {
      const { consequence } = turn;
      const reply =
        turn.result && 'text' in turn.result
          ? turn.result.text
          : turn.result?.kind === 'saved'
            ? `Изменение сохранено. ${
                Array.isArray(consequence)
                  ? consequence
                      .map(({ title, rows }) =>
                        [
                          title,
                          ...rows.map(
                            ({ field, after }) => `${field}: ${after}`,
                          ),
                        ].join('\n'),
                      )
                      .join('\n\n')
                  : (consequence ?? '')
              }`
            : undefined;
      return [
        { role: 'user' as const, text: turn.text.slice(0, 4000) },
        ...(reply?.trim()
          ? [{ role: 'assistant' as const, text: reply.slice(0, 4000) }]
          : []),
      ];
    });
    setTurns((current) => [...current, { id, text: text.trim(), location }]);
    setText('');
    try {
      const result = await request(
        {
          kind: 'message',
          id,
          session,
          text,
          context,
          history,
          ...(draft && draft.expires > Date.now() && { draft }),
        },
        controller.signal,
        (preview) => update(id, { preview }),
      );
      if (controller.signal.aborted) return;
      update(id, { result, preview: undefined });
    } catch {
      if (!controller.signal.aborted)
        update(id, {
          preview: undefined,
          result: {
            kind: 'read_error',
            text: 'Связь с Atlas прервалась. Повтори сообщение.',
          },
        });
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  return (
    <>
      <ActionIcon
        aria-label="Открыть чат Atlas"
        aria-expanded={opened}
        variant="default"
        className={styles.trigger}
        onClick={open}
      >
        <ChatCircleTextIcon size={20} aria-hidden="true" />
      </ActionIcon>
      <Drawer.Root
        position="right"
        opened={opened}
        onClose={close}
        size="min(100vw, 37rem)"
        transitionProps={reduced ? { duration: 0 } : undefined}
        onEnterTransitionEnd={scrollToEnd}
        classNames={{
          content: styles.content,
          header: styles.header,
          body: styles.body,
        }}
      >
        <Drawer.Overlay />
        <Drawer.Content p={0}>
          <Drawer.Header>
            <Drawer.Title>Чат Atlas</Drawer.Title>
            <Group gap={0} ml="auto" wrap="nowrap">
              <ActionIcon
                aria-label="Очистить чат"
                title="Очистить чат"
                variant="subtle"
                color="gray"
                className={styles.clear}
                disabled={busy || (!turns.length && !text)}
                onClick={() => {
                  if (active.current) return;
                  clear();
                  composer.current?.focus();
                }}
              >
                <TrashIcon size={18} aria-hidden="true" />
              </ActionIcon>
              <Drawer.CloseButton
                aria-label="Закрыть чат Atlas"
                className={styles.trigger}
              />
            </Group>
          </Drawer.Header>
          <Drawer.Body>
            <div
              role="log"
              aria-label="Диалог"
              aria-live="polite"
              ref={attachDialogue}
              className={styles.dialogue}
            >
              <Stack gap="sm">
                {turns.map((turn) => (
                  <Stack key={turn.id} gap="xs">
                    <div className={styles.question}>
                      <Text size="xs" c="dimmed">
                        {turn.location}
                      </Text>
                      <Text className={styles.text}>{turn.text}</Text>
                    </div>
                    {!turn.result && turn.preview && (
                      <div aria-hidden="true">
                        <MarkdownContent allowLinksAndImages={false}>
                          {turn.preview}
                        </MarkdownContent>
                      </div>
                    )}
                    {!turn.result && !turn.preview && (
                      <Text size="sm" c="dimmed">
                        Готовим ответ…
                      </Text>
                    )}
                    {turn.result?.kind === 'proposal' && (
                      <Stack gap="xs">
                        {turn.changedPlan && (
                          <Alert color="yellow">
                            Каталог изменился. Проверь обновлённый план.
                          </Alert>
                        )}
                        <ProposalPreview
                          consequences={turn.result.proposal.consequences}
                        />
                        <Group>
                          <Button
                            disabled={busy}
                            className={styles.trigger}
                            onClick={() => {
                              if (turn.result?.kind === 'proposal')
                                return resolve(turn.id, {
                                  kind: 'execute',
                                  proposal: turn.result.proposal,
                                });
                            }}
                          >
                            Подтвердить
                          </Button>
                          <Button
                            variant="default"
                            disabled={busy}
                            className={styles.trigger}
                            onClick={() => {
                              if (turn.result?.kind === 'proposal')
                                return resolve(turn.id, {
                                  kind: 'cancel',
                                  proposal: turn.result.proposal,
                                });
                            }}
                          >
                            Отменить
                          </Button>
                        </Group>
                      </Stack>
                    )}
                    {turn.result?.kind === 'saved' &&
                      turn.consequence !== undefined && (
                        <>
                          <Text>Изменение сохранено.</Text>
                          <ProposalPreview
                            consequences={turn.consequence}
                            saved
                          />
                        </>
                      )}
                    {turn.result?.kind === 'cancelled' && (
                      <Text>Действие отменено.</Text>
                    )}
                    {turn.result?.kind === 'unknown' && turn.pending && (
                      <Stack gap="xs">
                        <Text>Результат пока неизвестен.</Text>
                        <Group>
                          <Button
                            variant="default"
                            disabled={busy}
                            className={styles.trigger}
                            onClick={() => {
                              if (turn.pending)
                                return resolve(turn.id, turn.pending, 'status');
                            }}
                          >
                            Узнать статус
                          </Button>
                          {turn.pending.kind === 'execute' && (
                            <Button
                              variant="default"
                              disabled={busy}
                              className={styles.trigger}
                              onClick={() => {
                                if (turn.pending)
                                  return resolve(
                                    turn.id,
                                    turn.pending,
                                    'retry',
                                  );
                              }}
                            >
                              Повторить исполнение
                            </Button>
                          )}
                        </Group>
                      </Stack>
                    )}
                    {turn.result?.kind === 'conflict' && (
                      <Alert
                        color="yellow"
                        title="Объект изменился. Проверь актуальную версию и дай новое поручение."
                      >
                        {turn.result.objects.map((object, index) => (
                          <Text
                            key={
                              object.state === 'available' ? object.id : index
                            }
                            size="sm"
                          >
                            {object.state === 'available'
                              ? `${object.name} · версия ${object.revision}`
                              : object.state === 'read_error'
                                ? 'Не удалось прочитать актуальную версию.'
                                : 'Объект недоступен.'}
                          </Text>
                        ))}
                      </Alert>
                    )}
                    {turn === turns.at(-1) &&
                      turn.result?.kind === 'clarification' &&
                      turn.result.draft && (
                        <Button
                          variant="default"
                          className={styles.trigger}
                          onClick={() =>
                            update(turn.id, { result: { kind: 'cancelled' } })
                          }
                        >
                          Отменить создание
                        </Button>
                      )}
                    {turn.result &&
                      'text' in turn.result &&
                      (turn.result.kind === 'answer' ||
                      turn.result.kind === 'clarification' ? (
                        <MarkdownContent allowLinksAndImages={false}>
                          {turn.result.text}
                        </MarkdownContent>
                      ) : (
                        <Text className={styles.text}>{turn.result.text}</Text>
                      ))}
                    {turn.result &&
                    'links' in turn.result &&
                    turn.result.links?.length ? (
                      <ul className={styles.links}>
                        {turn.result.links.map(({ label, href }) => (
                          <li key={href}>
                            <Anchor
                              component={Link}
                              href={href}
                              underline="never"
                              className={styles.link}
                              onNavigate={(event) => {
                                event.preventDefault();
                                close();
                                if (
                                  window.dispatchEvent(
                                    new CustomEvent('atlas:navigate', {
                                      detail: { href },
                                      cancelable: true,
                                    }),
                                  )
                                )
                                  router.push(href);
                              }}
                            >
                              <span>{label}</span>
                              <ArrowUpRightIcon size={16} aria-hidden="true" />
                            </Anchor>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </Stack>
                ))}
              </Stack>
            </div>
            {renewal && (
              <Alert
                color="yellow"
                role="status"
                title="Требуется корпоративный вход"
              >
                <Text size="sm">
                  Вернитесь к чату после входа. Запрос продолжится
                  автоматически.
                </Text>
                <Group mt="xs">
                  <Anchor
                    href="/auth/login?refresh=1&returnTo=%2F"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={renewal.open}
                  >
                    Войти в новой вкладке
                  </Anchor>
                  <Button variant="subtle" onClick={renewal.cancel}>
                    Отменить запрос
                  </Button>
                </Group>
              </Alert>
            )}
            {expired ? (
              <Alert color="yellow" role="status">
                Сеанс чата завершён. Войдите снова.
              </Alert>
            ) : (
              <form onSubmit={send} className={styles.form}>
                <Text size="xs" c="dimmed" truncate title={location}>
                  {location}
                </Text>
                <div className={styles.composer}>
                  <Textarea
                    ref={composer}
                    data-autofocus
                    aria-label="Сообщение"
                    aria-describedby="atlas-chat-shortcuts"
                    placeholder="Что хотите узнать о каталоге?"
                    variant="unstyled"
                    classNames={{ input: styles.input }}
                    value={text}
                    maxLength={4000}
                    minRows={1}
                    maxRows={4}
                    autosize
                    onChange={(event) => setText(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (
                        event.key !== 'Enter' ||
                        event.shiftKey ||
                        event.nativeEvent.isComposing
                      )
                        return;
                      event.preventDefault();
                      if (!event.repeat)
                        event.currentTarget.form?.requestSubmit();
                    }}
                  />
                  <ActionIcon
                    type="submit"
                    aria-label="Отправить"
                    title="Отправить"
                    disabled={!text.trim() || busy}
                    className={styles.trigger}
                  >
                    <ArrowUpIcon size={21} weight="bold" aria-hidden="true" />
                  </ActionIcon>
                </div>
                <Text
                  id="atlas-chat-shortcuts"
                  size="xs"
                  c="dimmed"
                  className={styles.shortcuts}
                >
                  Enter — отправить · Shift+Enter — новая строка
                </Text>
              </form>
            )}
          </Drawer.Body>
        </Drawer.Content>
      </Drawer.Root>
    </>
  );
}
