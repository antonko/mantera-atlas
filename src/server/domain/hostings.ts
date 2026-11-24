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
import { parseStored } from './errors';
import { hostingSchema } from './hosting-schema';

export { listChanges } from './catalog';

type Context = Parameters<typeof createEntity>[3];
export const createHosting = async (
  pool: Pool,
  input: unknown,
  context: Context,
) =>
  parseStored(
    hostingSchema,
    await createEntity(pool, 'Hosting', input, context),
  );
export const updateHosting = async (
  pool: Pool,
  id: unknown,
  input: unknown,
  context: Context,
) =>
  parseStored(
    hostingSchema,
    await updateEntity(pool, 'Hosting', id, input, context),
  );
export const operateHosting = async (
  pool: Pool,
  id: unknown,
  action: 'archive' | 'restore' | 'revert',
  input: unknown,
  context: Context,
) =>
  parseStored(
    hostingSchema,
    await operateEntity(pool, 'Hosting', id, action, input, context),
  );
export const getHosting = async (pool: Pool, id: unknown) =>
  parseStored(hostingSchema, await getEntity(pool, 'Hosting', id));
export const getHostingBySlug = async (pool: Pool, slug: unknown) =>
  parseStored(hostingSchema, await getEntityBySlug(pool, 'Hosting', slug));
export const listHostings = async (pool: Pool, input: unknown = {}) => {
  const result = await listEntities(pool, 'Hosting', input);
  return {
    ...result,
    items: result.items.map((item) => parseStored(hostingSchema, item)),
  };
};
export const getHostingHistory = (
  pool: Pool,
  id: unknown,
  input: unknown = {},
) => getEntityHistory(pool, 'Hosting', id, input);
