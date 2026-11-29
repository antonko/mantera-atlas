import type { Pool } from 'pg';
import {
  type ChatMessage,
  type ChatStreamFrame,
  chatStreamType,
} from '@/chat/contract';
import { requireChatSession } from '@/server/auth/chat-session';
import { DomainError } from '@/server/domain/errors';
import { answerChatMessage } from './message';

export function streamChatAnswer(
  pool: Pool,
  token: string,
  message: ChatMessage,
  requestSignal: AbortSignal,
) {
  const disconnect = new AbortController();
  const signal = AbortSignal.any([requestSignal, disconnect.signal]);
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      function send(frame: ChatStreamFrame) {
        if (!signal.aborted)
          controller.enqueue(encoder.encode(`${JSON.stringify(frame)}\n`));
      }
      try {
        const result = await answerChatMessage(pool, token, message, signal);
        await requireChatSession(pool, token);
        send({ kind: 'result', result });
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof DomainError && error.status === 401) {
          send(
            error.body.code === 'CHAT_REFRESH_REQUIRED'
              ? {
                  kind: 'result',
                  result: {
                    kind: 'refresh_required',
                    text: error.body.message,
                  },
                }
              : { kind: 'expired' },
          );
        } else if (error instanceof DomainError && error.status === 403) {
          send({
            kind: 'result',
            result: {
              kind: 'refused',
              code: error.body.code,
              text: error.body.message,
            },
          });
        } else {
          console.error('CHAT_STREAM_FAILED');
          send({
            kind: 'result',
            result: {
              kind: 'read_error',
              text: 'Ответ прервался. Повтори вопрос.',
            },
          });
        }
      } finally {
        // cancel() already closed the stream; an HTTP abort alone did not.
        if (!disconnect.signal.aborted) controller.close();
      }
    },
    cancel() {
      disconnect.abort();
    },
  });
  return new Response(body, {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': `${chatStreamType}; charset=utf-8`,
      'X-Accel-Buffering': 'no',
    },
  });
}
