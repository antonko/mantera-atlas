'use server';
import { refresh } from 'next/cache';
import { arrangeService } from '@/components/diagrams/automatic-layout';
import { editorContext, requireAccess } from '@/server/auth/session';
import { getDatabasePool } from '@/server/db/client';
import type { DiagramLayout } from '@/server/domain/diagram-layout';
import { reportPublicError } from '@/server/domain/errors';
import {
  getServiceDiagram,
  saveServiceLayout,
} from '@/server/domain/service-diagram';

export async function saveServiceDiagram(
  environment: string,
  service: string,
  revision: number,
  layout: DiagramLayout,
) {
  try {
    const author = await editorContext();
    const savedRevision = await saveServiceLayout(
      getDatabasePool(),
      service,
      revision,
      layout,
      author,
      environment,
    );
    refresh();
    return { ok: true as const, revision: savedRevision };
  } catch (error) {
    const failure = reportPublicError(error, 'DIAGRAM_SAVE_FAILED', 'service');
    return {
      ok: false as const,
      message: failure.error.message,
      status: failure.status,
      conflict: failure.status === 409,
    };
  }
}

export async function arrangeServiceDiagram(
  environment: string,
  service: string,
) {
  await requireAccess();
  const graph = await getServiceDiagram(
    getDatabasePool(),
    service,
    environment,
  );
  return arrangeService(graph);
}
