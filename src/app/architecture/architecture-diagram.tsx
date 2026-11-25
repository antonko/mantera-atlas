'use client';
import '@xyflow/react/dist/style.css';
import { Button, Group, Text } from '@mantine/core';
import {
  applyNodeChanges,
  Background,
  BaseEdge,
  Controls,
  type Edge,
  type EdgeProps,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  type ReactFlowInstance,
  type Viewport,
} from '@xyflow/react';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { ObjectIcon } from '@/components/catalog/object-icon';
import type { Box } from '@/components/diagrams/orthogonal-path';
import { routeRelations } from '@/components/diagrams/route';
import { useDiagramSave } from '@/components/diagrams/use-diagram-save';
import type { ArchitectureNode } from '@/server/domain/architecture';
import { entityLabels, entityPaths } from '@/server/domain/catalog-schema';
import type { DiagramLayout, Point } from '@/server/domain/diagram-layout';
import { saveArchitecture } from './actions';
import {
  type ArchitectureLayout,
  blockHeight,
  blockWidth,
  header,
  inset,
} from './layout-graph';
import styles from './page.module.css';

type Block = Node<{ object?: ArchitectureNode }, 'block'>;
type Arrow = Edge<{ path: string }, 'uses'>;
function BlockNode({ data, selected }: NodeProps<Block>) {
  const o = data.object;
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
              href={`${entityPaths[o.kind]}/${o.slug}${o.kind === 'Service' ? '?tab=diagram' : ''}`}
            >
              {o.name}
            </Link>
          </div>
        </div>
      ) : (
        <strong className={styles.caption}>Размещение не указано</strong>
      )}
      {o?.kind === 'Service' && (
        <Handle type="source" position={Position.Right} isConnectable={false} />
      )}
      {o?.kind === 'DataResource' && (
        <Handle type="target" position={Position.Left} isConnectable={false} />
      )}
    </div>
  );
}
const nodeTypes = { block: BlockNode };
const edgeTypes = {
  uses: ({ data, markerEnd, style }: EdgeProps<Arrow>) => (
    <BaseEdge path={data?.path ?? ''} markerEnd={markerEnd} style={style} />
  ),
};
function blocks(
  layout: ArchitectureLayout,
  saved: DiagramLayout | null,
): Block[] {
  const byId = new Map(layout.nodes.map((n) => [n.id, n]));
  return layout.nodes.map((n) => {
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    const candidate = saved?.positions[n.id] ?? n.position;
    const extent: Block['extent'] = parent
      ? [
          [inset, header],
          [parent.width - inset, parent.height - inset],
        ]
      : undefined;
    const position = parent
      ? {
          x: Math.max(
            inset,
            Math.min(parent.width - inset - n.width, candidate.x),
          ),
          y: Math.max(
            header,
            Math.min(parent.height - inset - n.height, candidate.y),
          ),
        }
      : candidate;
    return {
      id: n.id,
      type: 'block',
      parentId: n.parentId,
      extent,
      position,
      width: n.width,
      height: n.height,
      data: { object: n.object },
      ariaLabel: n.object?.name ?? 'Размещение не указано',
    };
  });
}
export function ArchitectureDiagram({
  layout,
  saved,
  revision,
}: {
  layout: ArchitectureLayout;
  saved: DiagramLayout | null;
  revision: number;
}) {
  const [nodes, setNodes] = useState(() => blocks(layout, saved));
  const current = useRef(nodes);
  const flow = useRef<ReactFlowInstance<Block, Arrow>>(null);
  const { persist, message, failed, conflict } = useDiagramSave(
    revision,
    saveArchitecture,
  );
  function save(view = flow.current?.getViewport()) {
    if (view)
      void persist({
        positions: Object.fromEntries(
          current.current.map((n) => [n.id, n.position]),
        ),
        viewport: view,
      });
  }
  const edges = useMemo(() => {
    const absolute: Record<string, Point> = {};
    const leaves: Record<string, Point> = {};
    const obstacles: Box[] = [];
    for (const node of nodes) {
      const parent = node.parentId ? absolute[node.parentId] : undefined;
      const point = {
        x: node.position.x + (parent?.x ?? 0),
        y: node.position.y + (parent?.y ?? 0),
      };
      absolute[node.id] = point;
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
    const routes = routeRelations(
      leaves,
      layout.lines.map((e) => ({ ...e, relation: 'uses' })),
      obstacles,
      { width: blockWidth, height: blockHeight },
    );
    return routes.map(
      ({ relation, svg }): Arrow => ({
        id: `${relation.source}>${relation.target}`,
        source: relation.source,
        target: relation.target,
        type: 'uses',
        zIndex: 5,
        data: { path: svg },
        markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--atlas-link)' },
        style: { stroke: 'var(--atlas-link)', strokeWidth: 1.75 },
      }),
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
    <section className={styles.panel} aria-label="Общая схема архитектуры">
      <div className={styles.legend}>
        <Text size="sm">→ Сервис использует ресурс данных</Text>
        <Group gap="xs">
          <Text role="status" size="sm">
            {message}
          </Text>
          {failed && (
            <Button
              size="xs"
              onClick={() => (conflict ? window.location.reload() : save())}
            >
              {conflict ? 'Загрузить версию' : 'Повторить'}
            </Button>
          )}
          <Button
            variant="default"
            size="xs"
            disabled={conflict}
            onClick={async () => {
              const next = blocks(layout, null);
              current.current = next;
              setNodes(next);
              if (flow.current) await showStart(flow.current);
              save();
            }}
          >
            Авторазмещение
          </Button>
          <Button
            variant="default"
            size="xs"
            onClick={async () => {
              await flow.current?.fitView({ padding: 0.05, maxZoom: 1 });
              save();
            }}
          >
            Вся схема
          </Button>
        </Group>
      </div>
      <div className={styles.canvas}>
        <ReactFlow<Block, Arrow>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable={!conflict}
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
            const next = applyNodeChanges(changes, current.current);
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
            'node.a11yDescription.default':
              'Стрелки перемещают выбранный блок.',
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
      </div>
    </section>
  );
}
