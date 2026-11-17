import type { Pool } from 'pg';
import {
  createEntity,
  getEntity,
  getEntityBySlug,
  getEntityHistory,
  listEntities,
  operateEntity,
  updateEntity,
} from './catalog';
import { accountSchema } from './cloud-account-schema';

export { listChanges } from './catalog';

type Context = Parameters<typeof createEntity>[3];
export const createCloudAccount = async (
  pool: Pool,
  input: unknown,
  context: Context,
) =>
  accountSchema.parse(await createEntity(pool, 'CloudAccount', input, context));
export const updateCloudAccount = async (
  pool: Pool,
  id: unknown,
  input: unknown,
  context: Context,
) =>
  accountSchema.parse(
    await updateEntity(pool, 'CloudAccount', id, input, context),
  );
export const operateCloudAccount = async (
  pool: Pool,
  id: unknown,
  action: 'archive' | 'restore' | 'revert',
  input: unknown,
  context: Context,
) =>
  accountSchema.parse(
    await operateEntity(pool, 'CloudAccount', id, action, input, context),
  );
export const getCloudAccount = async (pool: Pool, id: unknown) =>
  accountSchema.parse(await getEntity(pool, 'CloudAccount', id));
export const getCloudAccountBySlug = async (pool: Pool, slug: unknown) =>
  accountSchema.parse(await getEntityBySlug(pool, 'CloudAccount', slug));
export const listCloudAccounts = async (pool: Pool, input: unknown = {}) => {
  const result = await listEntities(pool, 'CloudAccount', input);
  return {
    ...result,
    items: result.items.map((item) => accountSchema.parse(item)),
  };
};
export const getCloudAccountHistory = (
  pool: Pool,
  id: unknown,
  input: unknown = {},
) => getEntityHistory(pool, 'CloudAccount', id, input);
