'use server';
import { refresh } from 'next/cache';
import { arrangeService } from '@/components/diagrams/automatic-layout';
import { getDatabasePool } from '@/server/db/client';
import type { DiagramLayout } from '@/server/domain/diagram-layout';
import { reportPublicError } from '@/server/domain/errors';
import {
  getServiceDiagram,
  saveServiceLayout,
} from '@/server/domain/service-diagram';

export async function saveServiceDiagram(
  service: string,
  revision: number,
  layout: DiagramLayout,
) {
  try {
    const savedRevision = await saveServiceLayout(
      getDatabasePool(),
      service,
      revision,
      layout,
    );
    refresh();
    return { ok: true as const, revision: savedRevision };
  } catch (error) {
    const failure = reportPublicError(error, 'DIAGRAM_SAVE_FAILED', 'service');
    return {
      ok: false as const,
      message: failure.error.message,
      conflict: failure.status === 409,
    };
  }
}

export async function arrangeServiceDiagram(service: string) {
  const graph = await getServiceDiagram(getDatabasePool(), service);
  return arrangeService(graph);
}
