import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { ChatRequest, ChatResponse } from '@/chat/contract';
import { requireChatSession } from '@/server/auth/chat-session';
import { readSession, sessionMarker, tokenHash } from '@/server/db/auth';
import {
  type ChatReceipt,
  findChatReceipt,
  finishChatReceipt,
  reserveChatReceipt,
} from '@/server/db/chat-receipts';
import { getEntity, getRelations, tables } from '@/server/domain/catalog';
import {
  applyCatalogChanges,
  applyObjectPatch,
  objectMutationByName,
  requireCatalogAccess,
} from '@/server/domain/catalog-operations';
import { DomainError } from '@/server/domain/errors';
import { chatObjectHref } from './message';
import { archiveConsequenceHash, prepareChange } from './prepare';
import { chatRedactor } from './privacy';
import { matchesProposal } from './proposal';

async function responseForReceipt(
  pool: Pool,
  token: string,
  receipt: ChatReceipt | undefined,
): Promise<ChatResponse> {
  if (!receipt || receipt.state === 'pending') return { kind: 'unknown' };
  if (receipt.state === 'cancelled') return { kind: 'cancelled' };
  if (receipt.state === 'saved') {
    const links = [];
    const redact = chatRedactor(token);
    for (const { type, id, revision } of receipt.objects ?? []) {
      if (revision !== 1) continue;
      await requireChatSession(pool, token);
      try {
        const card = await getEntity(pool, type, id);
        const href = chatObjectHref(type, card.slug);
        if (redact(href) === href)
          links.push({ href, label: redact(card.name) });
      } catch {
        console.error('CHAT_SAVED_LINK_UNAVAILABLE');
      }
    }
    return {
      ...(links.length ? { links } : {}),
      kind: 'saved',
      transaction_id: receipt.transaction_id,
      objects: receipt.objects ?? [],
    };
  }
  const redact = chatRedactor(token);
  const objects = [];
  for (const { type, id } of receipt.conflicts ?? []) {
    await requireChatSession(pool, token);
    try {
      const item = await getEntity(pool, type, id);
      objects.push({
        state: 'available' as const,
        type,
        id,
        revision: item.revision,
        name: redact(item.name),
        href: chatObjectHref(type, item.slug),
      });
    } catch (error) {
      if (error instanceof DomainError && error.status === 404) {
        objects.push({ state: 'unavailable' as const });
      } else {
        console.error('CHAT_CONFLICT_READ_FAILED');
        objects.push({ state: 'read_error' as const });
      }
    }
  }
  return { kind: 'conflict', code: 'REVISION_CONFLICT', objects };
}

export async function resolveChatAction(
  pool: Pool,
  token: string,
  request: Exclude<ChatRequest, { kind: 'message' }>,
): Promise<ChatResponse> {
  const session = tokenHash(token);
  const { id } = request;
  if (request.kind === 'status')
    return responseForReceipt(
      pool,
      token,
      await findChatReceipt(pool, session, id),
    );

  const { proposal } = request;
  const operation = objectMutationByName.get(proposal.operation);
  const batch = proposal.operation === applyCatalogChanges.name;
  if (!matchesProposal(token, id, proposal) || (!operation && !batch))
    throw new DomainError(400, {
      code: 'INVALID_PROPOSAL',
      message: 'Предложение чата недействительно.',
    });

  const client = await pool.connect();
  let receipt: ChatReceipt | undefined;
  let changed: DomainError | undefined;
  try {
    await client.query('BEGIN');
    const sessionUser = await readSession(client, token, true);
    if (!sessionUser)
      throw new DomainError(503, {
        code: 'CHAT_RESULT_UNAVAILABLE',
        message:
          'Не удалось проверить право записи. Проверьте статус операции.',
      });
    const user = requireCatalogAccess(sessionUser, 'editor');
    if (await reserveChatReceipt(client, session, id, proposal.signature)) {
      if (proposal.expires <= Date.now())
        throw new DomainError(409, {
          code: 'PROPOSAL_EXPIRED',
          message: 'Срок предложения истёк. Повтори поручение.',
        });
      let result: Parameters<typeof finishChatReceipt>[3] = {
        state: 'cancelled',
      };
      if (request.kind === 'execute') {
        const transaction_id = randomUUID();
        await client.query('SAVEPOINT chat_write');
        try {
          const context = {
            origin: 'chat' as const,
            actor_user_id: user.id,
            actor_label: user.display_name,
            transaction_id,
          };
          if (operation) {
            if (operation.action === 'archive') {
              const { id } = operation.schema.parse(proposal.arguments) as {
                id: string;
              };
              await client.query(
                `SELECT id FROM ${tables[operation.type]} WHERE id=$1 FOR UPDATE`,
                [id],
              );
              const current = await getEntity(client, operation.type, id);
              if (
                current.revision === proposal.revisions[0]?.revision &&
                archiveConsequenceHash(
                  await getRelations(client, operation.type, id),
                ) !== proposal.evidence
              )
                throw new DomainError(409, {
                  code: 'PROPOSAL_CHANGED',
                  message: 'Входящие связи изменились. Дай новое поручение.',
                });
            }

            const { after } =
              operation.action === 'update'
                ? await applyObjectPatch(
                    client,
                    operation,
                    proposal.arguments,
                    context,
                  )
                : await operation.write(client, proposal.arguments, context);
            result = {
              state: 'saved',
              transaction_id,
              objects: [
                {
                  type: operation.type,
                  id: after.id,
                  revision: after.revision,
                },
              ],
            };
          } else {
            if (proposal.batch?.selection?.productId) {
              const members = await client.query<{ id: string }>(
                'SELECT id FROM services WHERE product_id=$1 AND archived_at IS NULL ORDER BY id LIMIT 201',
                [proposal.batch.selection.productId],
              );
              const reviewed = new Set(proposal.revisions.map((r) => r.id));
              if (
                members.rows.length !== reviewed.size ||
                members.rows.some((row) => !reviewed.has(row.id))
              )
                throw new DomainError(409, {
                  code: 'PLAN_CHANGED',
                  message: 'Состав группы изменился.',
                });
            }
            const applied = await applyCatalogChanges.write(
              client,
              proposal.arguments,
              context,
            );
            if (!('objects' in applied))
              throw new Error('CHAT_BATCH_RESULT_INVALID');
            const objects = applied.objects;
            result = {
              state: 'saved',
              transaction_id: objects.length ? transaction_id : undefined,
              objects: objects.map(({ object_type: type, id, revision }) => ({
                type,
                id,
                revision,
              })),
            };
          }
        } catch (error) {
          if (!(error instanceof DomainError)) throw error;
          if (
            batch &&
            ['PLAN_CHANGED', 'PLAN_HAS_ERRORS'].includes(error.body.code)
          ) {
            await client.query('ROLLBACK TO SAVEPOINT chat_write');
            changed = error;
          } else {
            if (error.body.code !== 'REVISION_CONFLICT') throw error;
            await client.query('ROLLBACK TO SAVEPOINT chat_write');
            result = {
              state: 'conflict',
              code: 'REVISION_CONFLICT',
              conflicts: proposal.revisions.map(({ type, id }) => ({
                type,
                id,
              })),
            };
          }
        }
        await client.query('RELEASE SAVEPOINT chat_write');
      }
      receipt = await finishChatReceipt(client, session, id, result);
      if (!receipt) throw new Error('CHAT_RECEIPT_MISSING');
    } else {
      receipt = await findChatReceipt(client, session, id);
      if (receipt?.fingerprint !== proposal.signature)
        throw new DomainError(409, {
          code: 'ACTION_ID_CONFLICT',
          message: 'Для этой отправки уже принято другое предложение.',
        });
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  if (changed) {
    requireCatalogAccess(await requireChatSession(pool, token), 'editor');
    if (changed.body.code === 'PLAN_HAS_ERRORS') {
      const errors = changed.body.plan?.errors;
      return {
        kind: 'refused',
        code: 'PLAN_HAS_ERRORS',
        text: chatRedactor(token)(
          Array.isArray(errors)
            ? errors.map((item) => item.error.message).join('\n')
            : changed.body.message,
        ),
      };
    }
    const selection = proposal.batch?.selection;
    const { plan_id: _oldPlan, ...desired } = proposal.arguments;
    const fresh = await prepareChange(
      pool,
      token,
      {
        kind: 'message',
        id: randomUUID(),
        session: sessionMarker(token),
        text: 'Повторная подготовка пакета',
        context: { section: '/' },
        history: [],
      },
      selection?.candidate ?? { action: 'apply_changes', desired },
      AbortSignal.timeout(60_000),
      () => {},
    );
    if (
      fresh?.kind === 'proposal' &&
      JSON.stringify(fresh.proposal.batch?.creates) ===
        JSON.stringify(proposal.batch?.creates)
    ) {
      return fresh;
    }
    return {
      kind: 'refused',
      code: 'PLAN_CHANGED',
      text:
        fresh && 'text' in fresh
          ? fresh.text
          : 'Состав действий изменился. Проверь объекты и дай новое поручение.',
    };
  }
  return responseForReceipt(pool, token, receipt);
}
