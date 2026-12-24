'use client';
import '@xyflow/react/dist/style.css';
import {
  applyNodeChanges,
  Background,
  Controls,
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
import { diagramGrid, snapDiagramPoint } from '@/components/diagrams/positions';
import { useDiagramSave } from '@/components/diagrams/use-diagram-save';
import {
  type ArchitectureNode,
  architectureMinZoom,
} from '@/server/domain/architecture';
import { entityLabels, entityPaths } from '@/server/domain/catalog-schema';
import type { DiagramLayout, Point } from '@/server/domain/diagram-layout';
import { saveArchitecture } from './actions';
import { ArchitectureLines, useRoutes } from './architecture-lines';
import { fitFrames } from './frame-geometry';
import type { ArchitectureLayout } from './layout-graph';
import { drawLines } from './lines';
import styles from './page.module.css';

type Block = Node<{ object?: ArchitectureNode }, 'block'>;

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
function blocks(
  layout: ArchitectureLayout,
  geometry: ReturnType<typeof fitFrames>,
): Block[] {
  return layout.nodes.map((n, i) => ({
    id: n.id,
    type: 'block',
    zIndex:
      n.object?.kind === 'Service' || n.object?.kind === 'DataResource'
        ? 5
        : undefined,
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
  environment,
  revision,
}: {
  layout: ArchitectureLayout;
  saved: DiagramLayout | null;
  canEdit: boolean;
  revision: number;
  environment: string;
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
  const [initialGeometry] = useState(() => fitFrames(layout.nodes, initial));
  const [nodes, setNodes] = useState(() => blocks(layout, initialGeometry));
  const current = useRef(nodes);
  const [drawing, setDrawing] = useState(() =>
    drawLines(layout, initialGeometry),
  );
  const [dragging, setDragging] = useState(false);
  const { output, status, viewport } = useRoutes(drawing, dragging);
  const lastLayout = useRef(layout);

  useLayoutEffect(() => {
    if (lastLayout.current === layout) return;
    lastLayout.current = layout;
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
    const geometry = fitFrames(layout.nodes, next);
    const reconciled = blocks(layout, geometry).map((node) => ({
      ...node,
      selected: previous.get(node.id)?.selected,
    }));
    current.current = reconciled;
    setNodes(reconciled);
    setDrawing(drawLines(layout, geometry, output));
  }, [initial, layout, output]);
  const flow = useRef<ReactFlowInstance<Block>>(null);
  // fitView ставит смену камеры в очередь. Фиксируем уже применённую
  // камеру в onMoveEnd, исключая программное центрирование при входе.
  const controlMove = useRef(false);
  function markControlMove() {
    controlMove.current = true;
  }
  const saveState = useDiagramSave(
    canEdit,
    revision,
    (r, l) => saveArchitecture(r, l, environment),
    saved?.viewport,
    () => {
      void flow.current?.fitView({ maxZoom: 1 });
    },
  );
  const { persist, conflict } = saveState;
  function save(view = flow.current?.getViewport()) {
    if (view)
      void persist({
        positions: positions.current,
        viewport: view,
      });
  }
  function showStart(api: ReactFlowInstance<Block>) {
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
          <small role="status" data-routing={status}>
            {status === 'failed'
              ? 'Часть линий показана упрощённо'
              : !dragging && status === 'pending'
                ? 'Уточняем связи…'
                : ''}
          </small>
        </span>
      }
      saveState={saveState}
      onRetry={() => save()}
      onArrange={async () => {
        positions.current = automatic;
        const geometry = fitFrames(layout.nodes, automatic);
        const next = blocks(layout, geometry);
        current.current = next;
        setNodes(next);
        setDrawing(drawLines(layout, geometry, output));
        setDragging(false);
        if (flow.current) await showStart(flow.current);
        save();
      }}
    >
      <ReactFlow<Block>
        ref={saveState.canvas}
        nodes={nodes}
        onlyRenderVisibleElements
        nodeTypes={nodeTypes}
        nodesDraggable={canEdit && !conflict}
        snapToGrid
        snapGrid={diagramGrid}
        nodesConnectable={false}
        edgesReconnectable={false}
        deleteKeyCode={null}
        multiSelectionKeyCode={null}
        elevateNodesOnSelect={false}
        defaultViewport={saved?.viewport}
        minZoom={architectureMinZoom}
        maxZoom={3}
        onInit={(instance) => {
          flow.current = instance;
          if (!saved) void showStart(instance);
          else if (saveState.needsFit()) void instance.fitView({ maxZoom: 1 });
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
            next = next.map((n, i) => {
              const g = geometry[i];
              return n.width === g.width &&
                n.height === g.height &&
                n.position.x === g.position.x &&
                n.position.y === g.position.y
                ? n
                : { ...n, ...g };
            });
            setDragging(moves.some((m) => m.dragging));
            setDrawing(drawLines(layout, geometry, output));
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
          if (event || controlMove.current) save(v);
          controlMove.current = false;
        }}
        proOptions={{ hideAttribution: true }}
        ariaLabelConfig={{
          'controls.zoomIn.ariaLabel': 'Увеличить',
          'controls.zoomOut.ariaLabel': 'Уменьшить',
          'controls.fitView.ariaLabel': 'Вписать схему',
          'node.a11yDescription.default': 'Стрелки перемещают выбранный блок.',
        }}
      >
        <ArchitectureLines drawing={output} viewport={viewport} />
        <Background gap={22} />
        <Controls
          showInteractive={false}
          onZoomIn={markControlMove}
          onZoomOut={markControlMove}
        />
      </ReactFlow>
    </DiagramPanel>
  );
}
