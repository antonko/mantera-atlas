'use client';
import '@xyflow/react/dist/style.css';
import { useComputedColorScheme } from '@mantine/core';
import { useMounted } from '@mantine/hooks';
import {
  applyNodeChanges,
  Background,
  BaseEdge,
  Controls,
  type Edge,
  type EdgeProps,
  MarkerType,
  type Node,
  ReactFlow,
  type ReactFlowInstance,
  type Viewport,
  ViewportPortal,
} from '@xyflow/react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  DiagramLayout,
  DiagramObject,
  DiagramRelation,
  Point,
} from '@/server/domain/diagram-layout';
import css from './diagram-canvas.module.css';
import { DiagramCard } from './diagram-card';
import { DiagramPanel } from './diagram-panel';
import { type DiagramFrame, placementLabel } from './frames';
import { diagramGrid, frameBounds, height, width } from './positions';
import { routeRelations } from './route';

import { type SaveResult, useDiagramSave } from './use-diagram-save';

type Card = Node<DiagramObject, 'card'>;
// При масштабе до 1 эти поля вмещают заголовок и границы самой крайней рамки.
const fitOptions = {
  padding: { top: '68px', bottom: '36px', x: '36px' },
  maxZoom: 1,
} as const;
const nodeTypes = { card: DiagramCard };
type RoutedEdge = Edge<
  { path: string; caption: string; labelAt?: Point },
  'routed'
>;
const edgeTypes = {
  routed: ({ data, markerEnd, style }: EdgeProps<RoutedEdge>) =>
    data && (
      <g opacity={style?.opacity}>
        <title>{data.caption}</title>
        <BaseEdge
          markerEnd={markerEnd}
          style={{ stroke: style?.stroke, strokeWidth: style?.strokeWidth }}
          path={data.path}
          label={data.labelAt && data.caption}
          labelX={data.labelAt?.x}
          labelY={data.labelAt?.y}
          labelBgPadding={[4, 2]}
          labelBgBorderRadius={3}
        />
      </g>
    ),
};
export function DiagramCanvas({
  canEdit,
  id,
  label,
  summary,
  frames,
  objects,
  relations,
  initial,
  automatic,
  viewport,
  revision,
  save,
  arrange,
}: {
  id: string;
  label: string;
  summary: string;
  frames: DiagramFrame[];
  objects: DiagramObject[];
  relations: DiagramRelation[];
  initial: Record<string, Point>;
  automatic?: Record<string, Point>;
  viewport?: Viewport;
  canEdit: boolean;
  revision: number;
  save: (
    id: string,
    revision: number,
    layout: DiagramLayout,
  ) => Promise<SaveResult>;
  arrange: (id: string) => Promise<Record<string, Point>>;
}) {
  const catalogNodes = useMemo<Card[]>(
    () =>
      objects.map((data) => ({
        id: data.id,
        type: 'card',
        data,
        position: initial[data.id],
        width,
        height,
        ariaLabel: data.placements?.length
          ? `${data.name}, ${placementLabel(data.placements)}`
          : data.name,
      })),
    [objects, initial],
  );
  const [nodes, setNodes] = useState(catalogNodes);
  const flow = useRef<ReactFlowInstance<Card, RoutedEdge> | null>(null);
  const positions = useRef(initial);
  useLayoutEffect(() => {
    const next = Object.fromEntries(
      catalogNodes.map((node) => [
        node.id,
        positions.current[node.id] ?? node.position,
      ]),
    );
    positions.current = next;
    setNodes((previous) => {
      const selection = new Map(
        previous.map((node) => [node.id, node.selected]),
      );
      return catalogNodes.map((node) => ({
        ...node,
        position: next[node.id],
        selected: selection.get(node.id),
      }));
    });
  }, [catalogNodes]);
  const [arranging, setArranging] = useState(false);
  const scheme = useComputedColorScheme('light');
  const mounted = useMounted();
  const saveState = useDiagramSave(canEdit, revision, (version, layout) =>
    save(id, version, layout),
  );
  const { persist, conflict, setMessage, reportConflict } = saveState;
  function persistView(view?: Viewport) {
    const viewport = view ?? flow.current?.getViewport();
    if (viewport) return persist({ positions: positions.current, viewport });
  }
  const selected = nodes.find((n) => n.selected)?.id;
  const geometry = useMemo(() => {
    const locations = {
      ...initial,
      ...Object.fromEntries(nodes.map((n) => [n.id, n.position])),
    };
    const bounds = frames.map(({ key, label, members }) => ({
      key,
      label,
      ...frameBounds(members.map((id) => locations[id])),
    }));
    const headers = bounds.map(({ x, y, width }) => ({
      x,
      y,
      width,
      height: 32,
    }));
    return {
      frames: bounds,
      routes: routeRelations(locations, relations, headers),
    };
  }, [initial, nodes, relations, frames]);
  const names = useMemo(
    () => new Map(objects.map((n) => [n.id, n.name])),
    [objects],
  );
  const edges = geometry.routes.map(
    ({ relation, svg, label, labelAt }): RoutedEdge => {
      const active =
        relation.source === selected || relation.target === selected;
      const stroke = active
        ? 'var(--diagram-edge-active)'
        : 'var(--diagram-edge)';
      return {
        ...relation,
        id: `${relation.relation}:${relation.source}:${relation.target}`,
        type: 'routed',
        ariaLabel: `${names.get(relation.source)} → ${names.get(relation.target)}${label ? ` · ${label}` : ''}`,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: stroke,
        },
        data: { path: svg, caption: label, labelAt },
        style: {
          stroke,
          strokeWidth: active ? 1.5 : 1.25,
          opacity: selected && !active ? 0.35 : 1,
        },
      };
    },
  );
  return (
    <DiagramPanel
      canEdit={canEdit}
      label={label}
      summary={summary}
      saveState={saveState}
      arranging={arranging}
      onRetry={() => void persistView()}
      onArrange={async () => {
        setArranging(true);
        try {
          const next = automatic ?? (await arrange(id));
          if (
            objects.some((n) => !next[n.id]) ||
            Object.keys(next).length !== objects.length
          ) {
            reportConflict(
              'Состав схемы изменился. Загрузите актуальную версию.',
            );
            return;
          }
          positions.current = next;
          setNodes((ns) => ns.map((n) => ({ ...n, position: next[n.id] })));
          await flow.current?.fitView(fitOptions);
          await persistView();
        } catch {
          setMessage('Не удалось разместить блоки. Повторите авторазмещение.');
        } finally {
          setArranging(false);
        }
      }}
    >
      <ReactFlow<Card, RoutedEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onInit={(instance) => {
          flow.current = instance;
          if (!viewport) void instance.fitView(fitOptions);
        }}
        onNodesChange={(changes) => {
          const moves = changes.filter(
            (c) => c.type === 'position' && c.position,
          );
          if (moves.length) {
            const next = { ...positions.current };
            for (const c of moves)
              if (c.type === 'position' && c.position) next[c.id] = c.position;
            positions.current = next;
          }
          setNodes((ns) => applyNodeChanges(changes, ns));
          if (moves.some((c) => c.type === 'position' && !c.dragging))
            void persistView();
        }}
        onMoveEnd={(event, v) => {
          if (event) void persistView(v);
        }}
        nodesConnectable={false}
        edgesReconnectable={false}
        deleteKeyCode={null}
        multiSelectionKeyCode={null}
        nodesDraggable={canEdit && !conflict && !arranging}
        snapToGrid
        snapGrid={diagramGrid}
        colorMode={mounted ? scheme : 'light'}
        defaultViewport={viewport}
        minZoom={0.05}
        maxZoom={3}
        ariaLabelConfig={{
          'controls.zoomIn.ariaLabel': 'Увеличить',
          'controls.zoomOut.ariaLabel': 'Уменьшить',
          'controls.fitView.ariaLabel': 'Вписать схему',
          'node.a11yDescription.default': 'Стрелки перемещают выбранный блок.',
        }}
      >
        {geometry.frames.length > 0 && (
          <ViewportPortal>
            {geometry.frames.map((item) => (
              <div
                key={item.key}
                aria-hidden="true"
                className={css.boundary}
                style={{
                  left: item.x,
                  top: item.y,
                  width: item.width,
                  height: item.height,
                }}
              >
                <span title={item.label}>{item.label}</span>
              </div>
            ))}
          </ViewportPortal>
        )}
        <Background gap={24} size={2} />
        <Controls
          fitViewOptions={fitOptions}
          showInteractive={false}
          onZoomIn={() => requestAnimationFrame(() => void persistView())}
          onZoomOut={() => requestAnimationFrame(() => void persistView())}
          onFitView={() => requestAnimationFrame(() => void persistView())}
        />
      </ReactFlow>
    </DiagramPanel>
  );
}
