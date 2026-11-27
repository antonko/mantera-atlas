import { ActionIcon, Button, Group, Text } from '@mantine/core';
import { CornersInIcon } from '@phosphor-icons/react/dist/ssr/CornersIn';
import { CornersOutIcon } from '@phosphor-icons/react/dist/ssr/CornersOut';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import css from './diagram-canvas.module.css';
import type { useDiagramSave } from './use-diagram-save';

export function DiagramPanel({
  canEdit,
  label,
  summary,
  saveState: { message, failed, conflict },
  onRetry,
  onArrange,
  arranging,
  children,
}: {
  canEdit: boolean;
  label: string;
  summary: ReactNode;
  saveState: Pick<
    ReturnType<typeof useDiagramSave>,
    'message' | 'failed' | 'conflict'
  >;
  onRetry: () => void;
  onArrange: () => void;
  arranging?: boolean;
  children: ReactNode;
}) {
  const stage = useRef<HTMLElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const open = fullscreen || expanded;
  useEffect(() => {
    const onChange = () =>
      setFullscreen(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [expanded]);
  async function toggleFullscreen() {
    const node = stage.current;
    if (!node) return;
    if (document.fullscreenElement === node) {
      await document.exitFullscreen();
      return;
    }
    if (expanded) {
      setExpanded(false);
      return;
    }
    try {
      await node.requestFullscreen();
    } catch {
      setExpanded(true);
    }
  }
  return (
    <section
      ref={stage}
      className={`${css.diagramCard} ${css.stage} ${expanded ? css.open : ''}`}
      aria-label={label}
    >
      <div className={css.diagramToolbar}>
        <Text size="sm">{summary}</Text>
        <Group gap="xs">
          <Text size="sm" role="status">
            {message}
          </Text>
          {failed && (
            <Button
              variant="light"
              onClick={() => (conflict ? window.location.reload() : onRetry())}
            >
              {conflict ? 'Загрузить версию' : 'Повторить'}
            </Button>
          )}
          {canEdit && (
            <Button
              variant="default"
              size="xs"
              loading={arranging}
              disabled={conflict}
              onClick={onArrange}
            >
              Авторазмещение
            </Button>
          )}
          <ActionIcon
            variant="default"
            size="input-xs"
            aria-pressed={open}
            aria-label={open ? 'Свернуть' : 'На весь экран'}
            title={open ? 'Свернуть' : 'На весь экран'}
            onClick={() => void toggleFullscreen()}
          >
            {open ? (
              <CornersInIcon size={16} aria-hidden="true" />
            ) : (
              <CornersOutIcon size={16} aria-hidden="true" />
            )}
          </ActionIcon>
        </Group>
      </div>
      <div className={css.canvas}>{children}</div>
    </section>
  );
}
