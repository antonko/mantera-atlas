import { useRef, useState } from 'react';
import type { DiagramLayout } from '@/server/domain/diagram-layout';
export type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; message: string; conflict: boolean };

export function useDiagramSave(
  canEdit: boolean,
  revision: number,
  save: (revision: number, layout: DiagramLayout) => Promise<SaveResult>,
) {
  const version = useRef(revision),
    pending = useRef<DiagramLayout | null>(null),
    saving = useRef(false);
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [failed, setFailed] = useState(false);
  async function persist(layout: DiagramLayout) {
    if (!canEdit || conflict) return;
    pending.current = layout;
    if (saving.current) return;
    saving.current = true;
    setMessage('Сохранение…');
    setFailed(false);
    try {
      while (pending.current) {
        const snapshot = pending.current;
        pending.current = null;
        const result = await save(version.current, snapshot);
        if (!result.ok) {
          setConflict(result.conflict);
          setFailed(true);
          setMessage(result.message);
          return;
        }
        version.current = result.revision;
      }
      setMessage('Сохранено');
    } catch {
      setMessage('Не удалось сохранить раскладку');
      setFailed(true);
    } finally {
      saving.current = false;
    }
  }
  return {
    persist,
    message,
    failed,
    conflict,
    setMessage,
    reportConflict: (message: string) => {
      setConflict(true);
      setFailed(true);
      setMessage(message);
    },
  };
}
