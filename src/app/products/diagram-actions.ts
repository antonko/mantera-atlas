'use server';
import { refresh } from 'next/cache';
import { automaticLayout } from '@/components/diagrams/automatic-layout';
import { editorContext, requireAccess } from '@/server/auth/session';
import { getDatabasePool } from '@/server/db/client';
import { reportPublicError } from '@/server/domain/errors';
import {
  type DiagramLayout,
  getProductDiagram,
  saveProductLayout,
} from '@/server/domain/product-diagram';

export async function saveDiagram(
  environment: string,
  product: string,
  revision: number,
  layout: DiagramLayout,
) {
  try {
    const author = await editorContext();
    const savedRevision = await saveProductLayout(
      getDatabasePool(),
      product,
      revision,
      layout,
      author,
      environment,
    );
    refresh();
    return { ok: true as const, revision: savedRevision };
  } catch (error) {
    const failure = reportPublicError(error, 'DIAGRAM_SAVE_FAILED', 'product');
    return {
      ok: false as const,
      message: failure.error.message,
      status: failure.status,
      conflict: failure.status === 409,
    };
  }
}

export async function arrangeDiagram(environment: string, product: string) {
  await requireAccess();
  const graph = await getProductDiagram(
    getDatabasePool(),
    product,
    environment,
  );
  return automaticLayout(graph);
}
