'use server';

import { z } from 'zod';
import { getDatabasePool } from '../../server/db/client';
import {
  createCloudAccount,
  getCloudAccountHistory,
  listChanges,
  operateCloudAccount,
  updateCloudAccount,
} from '../../server/domain/cloud-accounts';
import { publicError } from '../../server/domain/errors';

async function run<T>(operation: () => Promise<T>) {
  try {
    return { ok: true as const, value: await operation() };
  } catch (error) {
    return { ok: false as const, ...publicError(error) };
  }
}
export async function saveAccount(id: string | null, input: unknown) {
  return run(async () =>
    id
      ? updateCloudAccount(getDatabasePool(), id, input, { origin: 'web' })
      : createCloudAccount(getDatabasePool(), input, { origin: 'web' }),
  );
}
export async function accountOperation(
  id: string,
  rawAction: unknown,
  input: unknown,
) {
  return run(async () =>
    operateCloudAccount(
      getDatabasePool(),
      id,
      z.enum(['archive', 'restore', 'revert']).parse(rawAction),
      input,
      { origin: 'web' },
    ),
  );
}
export async function loadHistory(id: string, input: unknown) {
  return run(async () => getCloudAccountHistory(getDatabasePool(), id, input));
}
export async function loadChanges(input: unknown) {
  return run(async () => listChanges(getDatabasePool(), input));
}
