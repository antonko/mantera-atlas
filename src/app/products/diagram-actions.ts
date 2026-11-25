'use server';
import { refresh } from 'next/cache';
import { automaticLayout } from '@/components/diagrams/automatic-layout';
import { getDatabasePool } from '@/server/db/client';
import { reportPublicError } from '@/server/domain/errors';
import {
  type DiagramLayout,
  getProductDiagram,
  saveProductLayout,
} from '@/server/domain/product-diagram';

export async function saveDiagram(
  product: string,
  revision: number,
  layout: DiagramLayout,
) {
  try {
    const savedRevision = await saveProductLayout(
      getDatabasePool(),
      product,
      revision,
      layout,
    );
    refresh();
    return { ok: true as const, revision: savedRevision };
  } catch (error) {
    const failure = reportPublicError(error, 'DIAGRAM_SAVE_FAILED', 'product');
    return {
      ok: false as const,
      message: failure.error.message,
      conflict: failure.status === 409,
    };
  }
}

export async function arrangeDiagram(product: string) {
  const graph = await getProductDiagram(getDatabasePool(), product);
  return automaticLayout(graph);
}
