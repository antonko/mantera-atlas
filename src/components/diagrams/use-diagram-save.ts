import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { DiagramLayout } from '@/server/domain/diagram-layout';
export type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; message: string; conflict: boolean };

export function useDiagramSave(
  canEdit: boolean,
  revision: number,
  save: (revision: number, layout: DiagramLayout) => Promise<SaveResult>,
  viewport: DiagramLayout['viewport'] | undefined,
  fit: () => void,
) {
  const canvas = useRef<HTMLDivElement>(null);
  const fitView = useEffectEvent(fit);
  const lastSize = useRef(viewport?.canvas);
  // Координаты камеры зависят от размера полотна. Вписывание при смене
  // размера остаётся локальным и не меняет чужую сохранённую камеру.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height) return;
      const previous = lastSize.current;
      lastSize.current = { width, height };
      if (
        previous &&
        (previous.width !== width || previous.height !== height)
      ) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => fitView());
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  function needsFit() {
    const el = canvas.current;
    if (!viewport || !el) return true;
    return viewport.canvas
      ? el.clientWidth !== viewport.canvas.width ||
          el.clientHeight !== viewport.canvas.height
      : el.clientWidth < 768;
  }
  const version = useRef(revision),
    pending = useRef<DiagramLayout | null>(null),
    saving = useRef(false);
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [failed, setFailed] = useState(false);
  async function persist(layout: DiagramLayout) {
    if (!canEdit || conflict) return;
    pending.current = {
      ...layout,
      viewport: { ...layout.viewport, canvas: lastSize.current },
    };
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
    canvas,
    needsFit,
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
