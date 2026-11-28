'use client';
import '@xyflow/react/dist/style.css';
import {
  applyNodeChanges,
  Background,
  BaseEdge,
  Controls,
  type Edge,
  type EdgeProps,
  MarkerType,
  type Node,
  type NodeProps,
  ReactFlow,
  type ReactFlowInstance,
  type Viewport,
} from '@xyflow/react';
import Link from 'next/link';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ObjectIcon } from '@/components/catalog/object-icon';
import { DiagramCard } from '@/components/diagrams/diagram-card';
import { DiagramPanel } from '@/components/diagrams/diagram-panel';
import type { Box } from '@/components/diagrams/orthogonal-path';
import { diagramGrid, snapDiagramPoint } from '@/components/diagrams/positions';
import { routeRelations } from '@/components/diagrams/route';
import { useDiagramSave } from '@/components/diagrams/use-diagram-save';
import type { ArchitectureNode } from '@/server/domain/architecture';
import { entityLabels, entityPaths } from '@/server/domain/catalog-schema';
import type { DiagramLayout, Point } from '@/server/domain/diagram-layout';
import { saveArchitecture } from './actions';
import { blockWidth, fitFrames, header } from './frame-geometry';
import type { ArchitectureLayout } from './layout-graph';
import styles from './page.module.css';

type Block = Node<{ object?: ArchitectureNode }, 'block'>;
type Arrow = Edge<{ path: string; caption: string }, 'routed'>;
function BlockNode({ data, selected }: NodeProps<Block>) {
  const o = data.object;
  if (o?.kind === 'Service' || o?.kind === 'DataResource')
    return <DiagramCard data={o} selected={selected} />;
  return (
    <div
      data-kind={o?.kind ?? 'unplaced'}
      className={styles.item}
      data-selected={selected}
    >
      {o ? (
        <div className={styles.header}>
          <span className={styles.icon}>
            <ObjectIcon type={o.kind} />
          </span>
          <div>
            <small>{entityLabels[o.kind]}</small>
            <Link
              className="nodrag nopan"
              prefetch={false}
              title={o.name}
              href={`${entityPaths[o.kind]}/${o.slug}`}
            >
              {o.name}
            </Link>
          </div>
        </div>
      ) : (
        <strong className={styles.caption}>Размещение не указано</strong>
      )}
    </div>
  );
}
const nodeTypes = { block: BlockNode };
const edgeTypes = {
  routed: ({ data, markerEnd, style }: EdgeProps<Arrow>) =>
    data && (
      <g>
        <title>{data.caption}</title>
        <BaseEdge path={data.path} markerEnd={markerEnd} style={style} />
      </g>
    ),
};
function blocks(
  layout: ArchitectureLayout,
  positions: Record<string, Point>,
): Block[] {
  const geometry = fitFrames(layout.nodes, positions);
  return layout.nodes.map((n, i) => ({
    id: n.id,
    type: 'block',
    parentId: n.parentId,
    ...geometry[i],
    data: { object: n.object },
    ariaLabel: n.object?.name ?? 'Размещение не указано',
  }));
}
export function ArchitectureDiagram({
  canEdit,
  layout,
  saved,
  revision,
}: {
  layout: ArchitectureLayout;
  saved: DiagramLayout | null;
  canEdit: boolean;
  revision: number;
}) {
  const automatic = useMemo(
    () =>
      Object.fromEntries(
        layout.nodes.map((n) => [n.id, snapDiagramPoint(n.position)]),
      ),
    [layout],
  );
  const initial = useMemo(
    () =>
      Object.fromEntries(
        layout.nodes.map((n) => [
          n.id,
          saved?.positions[n.id] ?? automatic[n.id],
        ]),
      ),
    [layout, saved, automatic],
  );
  const positions = useRef<Record<string, Point>>(initial);
  const [nodes, setNodes] = useState(() => blocks(layout, initial));
  const current = useRef(nodes);
  useLayoutEffect(() => {
    const previous = new Map(current.current.map((node) => [node.id, node]));
    const next = Object.fromEntries(
      layout.nodes.map((node) => [
        node.id,
        previous.get(node.id)?.parentId === node.parentId
          ? (positions.current[node.id] ?? initial[node.id])
          : initial[node.id],
      ]),
    );
    positions.current = next;
    const reconciled = blocks(layout, next).map((node) => ({
      ...node,
      selected: previous.get(node.id)?.selected,
    }));
    current.current = reconciled;
    setNodes(reconciled);
  }, [initial, layout]);
  const flow = useRef<ReactFlowInstance<Block, Arrow>>(null);
  const saveState = useDiagramSave(canEdit, revision, saveArchitecture);
  const { persist, conflict } = saveState;
  function save(view = flow.current?.getViewport()) {
    if (view)
      void persist({
        positions: positions.current,
        viewport: view,
      });
  }
  const edges = useMemo(() => {
    const absolute: Record<string, Point> = {};
    const leaves: Record<string, Point> = {};
    const obstacles: Box[] = [];
    const names = new Map<string, string>();
    for (const node of nodes) {
      const parent = node.parentId ? absolute[node.parentId] : undefined;
      const point = {
        x: node.position.x + (parent?.x ?? 0),
        y: node.position.y + (parent?.y ?? 0),
      };
      absolute[node.id] = point;
      if (node.data.object) names.set(node.id, node.data.object.name);
      if (
        node.data.object?.kind === 'Service' ||
        node.data.object?.kind === 'DataResource'
      )
        leaves[node.id] = point;
      else
        obstacles.push({
          ...point,
          width: node.width ?? blockWidth,
          height: header,
        });
    }
    return routeRelations(leaves, layout.lines, obstacles).map(
      ({ relation, svg, label }): Arrow => {
        const { source, target } = relation;
        const caption = `${names.get(source)} → ${names.get(target)}${label ? ` · ${label}` : ''}`;
        return {
          id: `${relation.relation}:${source}>${target}`,
          source,
          target,
          type: 'routed',
          ariaLabel: caption,
          zIndex: 5,
          data: { path: svg, caption },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: 'var(--atlas-link)',
          },
          style: {
            stroke: 'var(--atlas-link)',
            strokeWidth: 1.75,
            strokeDasharray:
              relation.relation === 'depends_on' ? '6 4' : undefined,
          },
        };
      },
    );
  }, [nodes, layout.lines]);
  function showStart(api: ReactFlowInstance<Block, Arrow>) {
    const places = new Map<string, Point>();
    for (const node of layout.nodes) {
      const parent = node.parentId ? places.get(node.parentId) : undefined;
      const x = node.position.x + (parent?.x ?? 0),
        y = node.position.y + (parent?.y ?? 0);
      if (node.id === layout.startId)
        return api.setCenter(
          x + node.width / 2,
          y + Math.min(node.height, 420) / 2,
          { zoom: 0.86 },
        );
      places.set(node.id, { x, y });
    }
    return api.fitView({ maxZoom: 1 });
  }
  return (
    <DiagramPanel
      canEdit={canEdit}
      label="Общая схема архитектуры"
      summary={
        <span className={styles.legend}>
          <span>Использует ресурс данных</span>
          <span className={styles.dependency}>Зависит от сервиса</span>
        </span>
      }
      saveState={saveState}
      onRetry={() => save()}
      onArrange={async () => {
        positions.current = automatic;
        const next = blocks(layout, automatic);
        current.current = next;
        setNodes(next);
        if (flow.current) await showStart(flow.current);
        save();
      }}
    >
      <ReactFlow<Block, Arrow>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={canEdit && !conflict}
        snapToGrid
        snapGrid={diagramGrid}
        nodesConnectable={false}
        edgesReconnectable={false}
        deleteKeyCode={null}
        multiSelectionKeyCode={null}
        elevateNodesOnSelect={false}
        defaultViewport={saved?.viewport}
        minZoom={0.05}
        maxZoom={3}
        onInit={(instance) => {
          flow.current = instance;
          if (!saved) void showStart(instance);
        }}
        onNodesChange={(changes) => {
          let next = applyNodeChanges(changes, current.current);
          const moves = changes.filter((c) => c.type === 'position');
          if (moves.length) {
            const before = new Map(
              current.current.map((n) => [n.id, n.position]),
            );
            const updated = { ...positions.current };
            for (const move of moves) {
              const prev = before.get(move.id);
              if (!move.position || !prev) continue;
              const p = updated[move.id];
              updated[move.id] = {
                x: p.x + move.position.x - prev.x,
                y: p.y + move.position.y - prev.y,
              };
            }
            positions.current = updated;
            const geometry = fitFrames(layout.nodes, updated);
            next = next.map((n, i) => ({ ...n, ...geometry[i] }));
          }
          current.current = next;
          setNodes(next);
          if (
            changes.some(
              (c) => c.type === 'position' && c.position && !c.dragging,
            )
          )
            save();
        }}
        onMoveEnd={(event, v: Viewport) => {
          if (event) save(v);
        }}
        proOptions={{ hideAttribution: true }}
        ariaLabelConfig={{
          'controls.zoomIn.ariaLabel': 'Увеличить',
          'controls.zoomOut.ariaLabel': 'Уменьшить',
          'controls.fitView.ariaLabel': 'Вписать схему',
          'node.a11yDescription.default': 'Стрелки перемещают выбранный блок.',
        }}
      >
        <Background gap={22} />
        <Controls
          showInteractive={false}
          onZoomIn={() => requestAnimationFrame(() => save())}
          onZoomOut={() => requestAnimationFrame(() => save())}
          onFitView={() => requestAnimationFrame(() => save())}
        />
      </ReactFlow>
    </DiagramPanel>
  );
}
