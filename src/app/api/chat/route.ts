import { readRequestBody } from '@modelcontextprotocol/server';
import {
  type ChatResponse,
  chatRequest,
  chatStreamType,
} from '@/chat/contract';
import {
  chatSessionEnded,
  requireChatSession,
} from '@/server/auth/chat-session';
import { currentSessionToken } from '@/server/auth/session';
import { resolveChatAction } from '@/server/chat/action';
import { answerChatMessage } from '@/server/chat/message';
import { streamChatAnswer } from '@/server/chat/stream';
import { sessionMarker } from '@/server/db/auth';
import { getDatabasePool } from '@/server/db/client';
import { DomainError, publicError } from '@/server/domain/errors';

export const runtime = 'nodejs';

function respond(body: ChatResponse, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  if (!origin || origin !== process.env.ATLAS_ORIGIN)
    return respond(
      { kind: 'refused', text: 'Источник запроса не разрешён.' },
      403,
    );
  if (
    request.headers
      .get('content-type')
      ?.split(';', 1)[0]
      .trim()
      .toLowerCase() !== 'application/json'
  )
    return respond({ kind: 'refused', text: 'Ожидается запрос JSON.' }, 415);
  try {
    const token = await currentSessionToken();
    const pool = getDatabasePool();
    if (!token) throw chatSessionEnded();
    const body = await readRequestBody(request, 64 * 1024);
    if (body.tooLarge)
      return respond(
        { kind: 'refused', text: 'Слишком большой запрос чата.' },
        413,
      );
    const parsed = chatRequest.safeParse(JSON.parse(body.text));
    if (!parsed.success)
      return respond(
        { kind: 'refused', text: 'Некорректный запрос чата.' },
        400,
      );
    if (parsed.data.session !== sessionMarker(token)) throw chatSessionEnded();
    await requireChatSession(pool, token);
    request.signal.throwIfAborted();
    if (parsed.data.kind === 'message') {
      if (request.headers.get('accept') === chatStreamType)
        return streamChatAnswer(pool, token, parsed.data, request.signal);
      const result = await answerChatMessage(
        pool,
        token,
        parsed.data,
        request.signal,
      );
      request.signal.throwIfAborted();
      await requireChatSession(pool, token);
      request.signal.throwIfAborted();
      return respond(result);
    }
    const response = await resolveChatAction(pool, token, parsed.data);
    await requireChatSession(pool, token);
    return respond(response, response.kind === 'conflict' ? 409 : 200);
  } catch (error) {
    if (error instanceof SyntaxError)
      return respond({ kind: 'refused', text: 'Некорректный JSON.' }, 400);
    if (error instanceof DomainError) {
      const { code, message } = error.body;
      if (code === 'CHAT_REFRESH_REQUIRED')
        return respond({ kind: 'refresh_required', text: message }, 401);
      const text =
        error.status === 403 && code === 'FORBIDDEN'
          ? `${message} Можешь задать вопрос о каталоге или обратиться за доступом.`
          : message;
      return respond({ kind: 'refused', code, text }, error.status);
    }
    const failure = publicError(error);
    if (failure.status === 400)
      return respond(
        {
          kind: 'refused',
          code: failure.error.code,
          text: failure.error.message,
        },
        400,
      );
    console.error('CHAT_REQUEST_FAILED');
    return respond(
      {
        kind: 'read_error',
        text: 'Чат временно недоступен. Повтори запрос.',
      },
      503,
    );
  }
}
