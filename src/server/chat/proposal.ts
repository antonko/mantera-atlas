import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ChatDraft, ChatProposal } from '@/chat/contract';
import { sessionProposalKey } from '@/server/db/auth';

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  return value;
}

type UnsignedProposal = Omit<ChatProposal, 'signature'>;

function signature(token: string, proposal: UnsignedProposal) {
  return createHmac('sha256', sessionProposalKey(token))
    .update(JSON.stringify(canonical(proposal)))
    .digest('base64url');
}

export function signProposal(
  token: string,
  data: Omit<UnsignedProposal, 'expires'>,
): ChatProposal {
  const proposal = { ...data, expires: Date.now() + 5 * 60_000 };
  return { ...proposal, signature: signature(token, proposal) };
}

export function matchesProposal(
  token: string,
  id: string,
  { signature: proof, ...proposal }: ChatProposal,
) {
  return (
    id === proposal.id &&
    timingSafeEqual(Buffer.from(proof), Buffer.from(signature(token, proposal)))
  );
}

function draftSignature(token: string, draft: Omit<ChatDraft, 'signature'>) {
  return createHmac('sha256', sessionProposalKey(token))
    .update('atlas/chat/draft/v1')
    .update(JSON.stringify(canonical(draft)))
    .digest('base64url');
}
export function signDraft(
  token: string,
  data: Omit<ChatDraft, 'expires' | 'signature'>,
): ChatDraft {
  const draft = { ...data, expires: Date.now() + 300_000 };
  return { ...draft, signature: draftSignature(token, draft) };
}
export function validDraft(token: string, { signature, ...draft }: ChatDraft) {
  return (
    draft.expires > Date.now() &&
    timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(draftSignature(token, draft)),
    )
  );
}
