'use server';
import { refresh } from 'next/cache';
import { editorContext } from '@/server/auth/session';
import { getDatabasePool } from '@/server/db/client';
import { saveArchitectureLayout } from '@/server/domain/architecture-layout';
import type { DiagramLayout } from '@/server/domain/diagram-layout';
import { reportPublicError } from '@/server/domain/errors';
export async function saveArchitecture(
  revision: number,
  layout: DiagramLayout,
  environment = 'production',
) {
  try {
    const author = await editorContext();
    const savedRevision = await saveArchitectureLayout(
      getDatabasePool(),
      revision,
      layout,
      author,
      environment,
    );
    refresh();
    return { ok: true as const, revision: savedRevision };
  } catch (error) {
    const failure = reportPublicError(
      error,
      'DIAGRAM_SAVE_FAILED',
      'architecture',
    );
    return {
      ok: false as const,
      message: failure.error.message,
      status: failure.status,
      conflict: failure.status === 409,
    };
  }
}
