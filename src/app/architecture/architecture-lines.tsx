import { useStore, ViewportPortal } from '@xyflow/react';
import {
  memo,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Box } from '@/components/diagrams/orthogonal-path';
import type { Point } from '@/server/domain/diagram-layout';
import { clipPath, type Drawing, intersects } from './lines';
import styles from './page.module.css';

export function useRoutes(drawing: Drawing, dragging: boolean) {
  const [result, setResult] = useState<{
    input: Drawing;
    output: Drawing;
    failed: boolean;
  }>();
  const viewport = useRef<Box | null>(null);
  useEffect(() => {
    if (dragging || drawing.lines.every((l) => l.precise)) return;
    let worker: Worker | undefined;
    const fail = () => {
      worker?.terminate();
      setResult({ input: drawing, output: drawing, failed: true });
    };
    // После установки камеры сначала уточняем видимые линии. Перемещение
    // камеры не перезапускает расчёт и не меняет состав схемы.
    const frame = requestAnimationFrame(() => {
      const visible: number[] = [],
        rest: number[] = [];
      const view = viewport.current;
      drawing.lines.forEach((line, i) => {
        if (!line.precise)
          (view && intersects(line.path, view) ? visible : rest).push(i);
      });
      const order = visible.concat(rest);
      const lines = drawing.lines.slice();
      let offset = 0;
      let failed = false;
      try {
        worker = new Worker(new URL('./route.worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onerror = fail;
        worker.onmessageerror = fail;
        worker.onmessage = ({ data }: MessageEvent<(Point[] | null)[]>) => {
          for (const path of data) {
            const index = order[offset++];
            if (path)
              lines[index] = {
                ...lines[index],
                path,
                precise: true,
              };
            else failed = true;
          }
          setResult({
            input: drawing,
            output: { ...drawing, lines: lines.slice() },
            failed,
          });
          if (offset === order.length) worker?.terminate();
        };
        worker.postMessage({
          boxes: Array.from(drawing.boxes.values()),
          ports: order.map((i) => drawing.lines[i].ports),
          visible: visible.length,
        });
      } catch {
        fail();
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      worker?.terminate();
    };
  }, [drawing, dragging]);
  const current = result?.input === drawing ? result : undefined;
  const output = current?.output ?? drawing;
  const status = current?.failed
    ? 'failed'
    : output.lines.some((l) => !l.precise)
      ? 'pending'
      : 'ready';
  return { output, viewport, status };
}

const Arrow = memo(function Arrow({
  line,
  view,
}: {
  view: Box;
  line: Drawing['lines'][number];
}) {
  const { d, arrow } = clipPath(line.path, view);
  if (!d) return null;
  return (
    <path
      aria-label={line.caption}
      d={d}
      strokeDasharray={line.dashed ? '6 4' : undefined}
      markerEnd={arrow ? 'url(#architecture-arrow)' : undefined}
    >
      <title>{line.caption}</title>
    </path>
  );
});

export const ArchitectureLines = memo(function ArchitectureLines({
  drawing,
  viewport,
}: {
  drawing: Drawing;
  viewport: RefObject<Box | null>;
}) {
  const [tx, ty, zoom] = useStore((s) => s.transform);
  const w = useStore((s) => s.width),
    h = useStore((s) => s.height);
  // Двигаем окно отрисовки шагами. Внутри шага SVG едет вместе с камерой.
  const step = 512;
  const x = Math.floor(-tx / zoom / step) * step - 32;
  const y = Math.floor(-ty / zoom / step) * step - 32;
  const right = Math.ceil((w - tx) / zoom / step) * step + 32;
  const bottom = Math.ceil((h - ty) / zoom / step) * step + 32;
  const view = useMemo(
    () => ({ x, y, width: right - x, height: bottom - y }),
    [x, y, right, bottom],
  );
  const arrows = useMemo(
    () =>
      drawing.lines.map((line) =>
        intersects(line.path, view) ? (
          <Arrow key={line.id} line={line} view={view} />
        ) : null,
      ),
    [view, drawing],
  );
  useLayoutEffect(() => {
    viewport.current = view;
  });
  return (
    <ViewportPortal>
      <svg className={styles.routes} aria-label="Связи архитектуры">
        <title>Связи архитектуры</title>
        <defs>
          <marker
            id="architecture-arrow"
            markerWidth="8"
            markerHeight="8"
            refX="8"
            refY="4"
            orient="auto"
          >
            <path d="M0 0 L8 4 L0 8 Z" fill="var(--atlas-link)" stroke="none" />
          </marker>
        </defs>
        {arrows}
      </svg>
    </ViewportPortal>
  );
});
