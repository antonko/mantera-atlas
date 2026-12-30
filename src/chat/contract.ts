import { z } from 'zod';
import { objectTypeSchema } from '@/server/domain/catalog-schema';
import { slugSchema } from '@/server/domain/hosting-schema';

export const chatSection = z.enum([
  '/',
  '/products',
  '/environments',
  '/services',
  '/repositories',
  '/hostings',
  '/hosts',
  '/kubernetes-clusters',
  '/data',
  '/external-systems',
  '/teams',
  '/organizations',
  '/architecture',
  '/changes',
  '/settings/mcp',
]);

export const chatTabs = {
  overview: 'Обзор',
  relations: 'Связи',
  diagram: 'Схема',
  impact: 'Влияние',
  history: 'История',
} as const;

export const chatContext = z.strictObject({
  section: chatSection,
  object: z
    .strictObject({
      type: objectTypeSchema,
      environment: z.string().max(100).optional(),
      id: z.uuid(),
      tab: z
        .enum(['overview', 'relations', 'diagram', 'impact', 'history'])
        .optional(),
    })
    .optional(),
});
export type ChatContext = z.infer<typeof chatContext>;

const messageText = z.string().trim().min(1).max(4000);
const requestFields = {
  id: z.uuid(),
  session: z.string().regex(/^[\w-]{43}$/),
};
export const chatDraft = z.strictObject({
  id: z.uuid(),
  action: z.literal('create'),
  type: objectTypeSchema,
  fields: z.record(z.string(), z.json()),
  missing: z.array(z.string()).min(1),
  expires: z.number().int(),
  signature: requestFields.session,
});
export type ChatDraft = z.infer<typeof chatDraft>;
const revision = z.strictObject({
  type: objectTypeSchema,
  id: z.uuid(),
  revision: z.number().int().positive(),
});
const proposalSection = z.strictObject({
  title: z.string(),
  rows: z.array(
    z.strictObject({
      field: z.string(),
      before: z.string().optional(),
      after: z.string(),
    }),
  ),
});
export const chatProposal = z.strictObject({
  id: z.uuid(),
  operation: z.string().regex(/^[a-z_]+$/),
  arguments: z.record(z.string(), z.json()),
  revisions: z.array(revision),
  consequences: z.union([z.string().max(12000), z.array(proposalSection)]),
  confirmation: z.literal(true),
  batch: z
    .strictObject({
      creates: z.array(z.string()).max(200),
      selection: z
        .strictObject({
          candidate: z.record(z.string(), z.json()),
          productId: z.uuid().optional(),
          context: chatContext.optional(),
        })
        .optional(),
    })
    .optional(),
  expires: z.number().int(),
  signature: requestFields.session,
});
export type ChatProposal = z.infer<typeof chatProposal>;

export const chatRequest = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('message'),
    ...requestFields,
    context: chatContext,
    text: messageText,
    draft: chatDraft.optional(),
    history: z
      .array(
        z.strictObject({
          role: z.enum(['user', 'assistant']),
          text: messageText,
        }),
      )
      .max(6)
      .default([]),
  }),
  z.strictObject({
    kind: z.literal('execute'),
    ...requestFields,
    proposal: chatProposal,
  }),
  z.strictObject({
    kind: z.literal('cancel'),
    ...requestFields,
    proposal: chatProposal,
  }),
  z.strictObject({ kind: z.literal('status'), ...requestFields }),
]);
export type ChatRequest = z.infer<typeof chatRequest>;
export type ChatMessage = Extract<ChatRequest, { kind: 'message' }>;

const link = z.strictObject({
  label: z.string(),
  href: z.string().refine((href) => {
    if (/^\/[a-z-]+\/[a-z0-9-]+$/.test(href)) return true;
    const match = /^\/services\/([a-z0-9-]+)\?env=(.+)$/.exec(href);
    return (
      !!match &&
      slugSchema.safeParse(match[1]).success &&
      slugSchema.safeParse(match[2]).success
    );
  }),
});
export const chatResponse = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('answer'),
    text: z.string(),
    links: z.array(link),
  }),
  z.strictObject({ kind: z.literal('proposal'), proposal: chatProposal }),
  z.strictObject({
    kind: z.literal('saved'),
    links: z.array(link).optional(),
    objects: z.array(revision),
    transaction_id: z.uuid().nullable(),
  }),
  z.strictObject({ kind: z.literal('cancelled') }),
  z.strictObject({ kind: z.literal('unknown') }),
  z.strictObject({ kind: z.literal('refresh_required'), text: z.string() }),
  z.strictObject({
    kind: z.literal('conflict'),
    code: z.literal('REVISION_CONFLICT'),
    objects: z.array(
      z.discriminatedUnion('state', [
        revision.extend({
          state: z.literal('available'),
          name: z.string(),
          href: link.shape.href,
        }),
        z.strictObject({ state: z.enum(['unavailable', 'read_error']) }),
      ]),
    ),
  }),
  z.strictObject({
    kind: z.enum([
      'clarification',
      'read_error',
      'model_unavailable',
      'refused',
    ]),
    text: z.string(),
    code: z.string().optional(),
    draft: chatDraft.optional(),
    links: z.array(link).optional(),
  }),
]);
export type ChatResponse = z.infer<typeof chatResponse>;

export const chatStreamType = 'application/x-ndjson';
export const chatStreamFrame = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('preview'), text: z.string() }),
  z.strictObject({ kind: z.literal('result'), result: chatResponse }),
  z.strictObject({ kind: z.literal('expired') }),
]);
export type ChatStreamFrame = z.infer<typeof chatStreamFrame>;
