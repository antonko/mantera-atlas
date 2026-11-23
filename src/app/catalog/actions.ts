'use server';
import { z } from 'zod';
import { getDatabasePool } from '@/server/db/client';
import {
  createEntity,
  getEntityHistory,
  getEntityRelationOptions,
  getRelations,
  listChanges,
  operateEntity,
  searchCatalog,
  updateEntity,
} from '@/server/domain/catalog';
import { objectTypeSchema } from '@/server/domain/catalog-schema';
import { reportPublicError } from '@/server/domain/errors';

async function run<T>(name: string, operation: () => Promise<T>) {
  try {
    return { ok: true as const, value: await operation() };
  } catch (error) {
    return {
      ok: false as const,
      ...reportPublicError(error, 'SERVER_ACTION_FAILED', name),
    };
  }
}
export async function saveEntity(
  rawType: unknown,
  id: string | null,
  input: unknown,
) {
  return run('saveEntity', () => {
    const type = objectTypeSchema.parse(rawType);
    return id
      ? updateEntity(getDatabasePool(), type, id, input, { origin: 'web' })
      : createEntity(getDatabasePool(), type, input, { origin: 'web' });
  });
}
export async function entityOperation(
  rawType: unknown,
  id: string,
  rawAction: unknown,
  input: unknown,
) {
  return run('entityOperation', () =>
    operateEntity(
      getDatabasePool(),
      objectTypeSchema.parse(rawType),
      id,
      z.enum(['archive', 'restore', 'revert']).parse(rawAction),
      input,
      { origin: 'web' },
    ),
  );
}
export async function loadEntityHistory(
  rawType: unknown,
  id: string,
  input: unknown,
) {
  return run('loadEntityHistory', () =>
    getEntityHistory(
      getDatabasePool(),
      objectTypeSchema.parse(rawType),
      id,
      input,
    ),
  );
}

export async function loadEntityRelations(rawType: unknown, id: string) {
  return run('loadEntityRelations', () =>
    getRelations(getDatabasePool(), objectTypeSchema.parse(rawType), id),
  );
}

export async function loadEntityRelationOptions(rawType: unknown) {
  return run('loadEntityRelationOptions', () =>
    getEntityRelationOptions(
      getDatabasePool(),
      objectTypeSchema.parse(rawType),
    ),
  );
}

export async function loadChanges(input: unknown) {
  return run('loadChanges', () => listChanges(getDatabasePool(), input));
}

export async function loadCatalogSearch(q: unknown) {
  return run('loadCatalogSearch', () =>
    searchCatalog(getDatabasePool(), { q, page_size: 10 }, 'relevance'),
  );
}
