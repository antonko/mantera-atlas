'use server';
import { z } from 'zod';
import { editorContext, requireAccess } from '@/server/auth/session';
import { getDatabasePool } from '@/server/db/client';
import {
  createEntity,
  getEntityHistory,
  getEntityRelationOptions,
  listChanges,
  operateEntity,
  previewArchive,
  searchCatalog,
  updateEntity,
} from '@/server/domain/catalog';
import { objectTypeSchema } from '@/server/domain/catalog-schema';
import { reportPublicError } from '@/server/domain/errors';

async function run<T>(name: string, operation: () => Promise<T>) {
  try {
    await requireAccess();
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
  return run('saveEntity', async () => {
    const author = await editorContext();
    const type = objectTypeSchema.parse(rawType);
    return id
      ? updateEntity(getDatabasePool(), type, id, input, author)
      : createEntity(getDatabasePool(), type, input, author);
  });
}
export async function entityOperation(
  rawType: unknown,
  id: string,
  rawAction: unknown,
  input: unknown,
) {
  return run('entityOperation', async () => {
    const author = await editorContext();
    return operateEntity(
      getDatabasePool(),
      objectTypeSchema.parse(rawType),
      id,
      z.enum(['archive', 'restore', 'revert']).parse(rawAction),
      input,
      author,
    );
  });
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

export async function loadArchivePlan(rawType: unknown, id: string) {
  return run('loadArchivePlan', () =>
    previewArchive(getDatabasePool(), objectTypeSchema.parse(rawType), id),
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
  return run('loadChanges', () => {
    const query = z.record(z.string(), z.unknown()).parse(input);
    for (const key of ['from', 'to']) {
      const value = query[key];
      if (
        typeof value === 'string' &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(value)
      ) {
        const date = new Date(value + '+03:00');
        if (!Number.isNaN(date.getTime())) query[key] = date.toISOString();
      }
    }
    return listChanges(getDatabasePool(), query);
  });
}

export async function loadCatalogSearch(q: unknown, archive?: unknown) {
  return run('loadCatalogSearch', () =>
    searchCatalog(
      getDatabasePool(),
      { q, archive, page_size: 10 },
      'relevance',
    ),
  );
}
