'use client';
import '@xyflow/react/dist/style.css';
import {
  Background,
  Controls,
  type Node,
  type NodeProps,
  ReactFlow,
  type ReactFlowInstance,
} from '@xyflow/react';
import Link from 'next/link';
import { useId, useRef } from 'react';
import { ObjectIcon } from '@/components/catalog/object-icon';
import type { ArchitectureNode } from '@/server/domain/architecture';
import { entityLabels, entityPaths } from '@/server/domain/catalog-schema';
import type { ArchitectureLayout, LayoutItem } from './layout-graph';
import styles from './page.module.css';

function ObjectLink({ object }: { object: ArchitectureNode }) {
  const href = `${entityPaths[object.kind]}/${object.slug}${object.kind === 'Service' ? '?tab=diagram' : ''}`;
  return (
    <Link
      className="nodrag nopan"
      prefetch={false}
      href={href}
      title={object.name}
    >
      {object.name}
    </Link>
  );
}
function Item({ item }: { item: LayoutItem }) {
  const { object, hosts } = item;
  return (
    <div
      data-kind={object?.kind ?? (hosts ? 'hosts' : 'unplaced')}
      className={styles.item}
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
        height: item.height,
      }}
    >
      {hosts ? (
        <>
          <div className={styles.caption}>
            Серверы без нагрузки · {hosts.length}
          </div>
          <ul className="nowheel nopan">
            {hosts.map((host) => (
              <li key={host.id}>
                <ObjectLink object={host} />
              </li>
            ))}
          </ul>
        </>
      ) : object ? (
        <div className={styles.header}>
          <span className={styles.icon}>
            <ObjectIcon type={object.kind} />
          </span>
          <div>
            <small>{entityLabels[object.kind]}</small>
            <ObjectLink object={object} />
          </div>
        </div>
      ) : (
        <strong className={styles.caption}>Размещение не указано</strong>
      )}
      {item.children.map((child) => (
        <Item key={child.id} item={child} />
      ))}
    </div>
  );
}
type CanvasNode = Node<ArchitectureLayout, 'architecture'>;
function MapNode({ data }: NodeProps<CanvasNode>) {
  const arrow = useId();
  return (
    <>
      {data.sites.map((site) => (
        <Item key={site.id} item={site} />
      ))}
      <svg
        className={styles.lines}
        aria-label="Связи использования ресурсов"
        width={data.width}
        height={data.height}
      >
        <title>Сервисы используют ресурсы данных</title>
        <defs>
          <marker
            id={arrow}
            viewBox="0 0 10 10"
            refX="10"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M0 0 L10 5 L0 10 Z" fill="currentColor" />
          </marker>
        </defs>
        {data.lines.map((line) => (
          <path
            key={line.id}
            d={line.path}
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
            markerEnd={`url(#${arrow})`}
          />
        ))}
      </svg>
    </>
  );
}
const nodeTypes = { architecture: MapNode };
export function ArchitectureDiagram({
  layout,
}: {
  layout: ArchitectureLayout;
}) {
  const api = useRef<ReactFlowInstance<CanvasNode>>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const nodes: CanvasNode[] = [
    {
      id: 'map',
      type: 'architecture',
      data: layout,
      position: { x: 0, y: 0 },
      initialWidth: layout.width,
      initialHeight: layout.height,
      style: { width: layout.width, height: layout.height },
    },
  ];
  return (
    <section className={styles.panel} aria-label="Общая схема архитектуры">
      <div className={styles.legend}>
        <span aria-hidden="true">⟶</span> Сервис использует ресурс данных
        <button
          type="button"
          onClick={() =>
            void api.current?.fitView({ padding: 0.05, maxZoom: 1 })
          }
        >
          Вся схема
        </button>
      </div>
      <div ref={canvas} className={styles.canvas}>
        <ReactFlow
          nodes={nodes}
          nodeTypes={nodeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          elementsSelectable={false}
          onInit={(instance) => {
            api.current = instance;
            const area = canvas.current;
            if (!area) return;
            const fit = Math.min(
              1,
              area.clientWidth / (layout.width + 32),
              area.clientHeight / (layout.height + 32),
            );
            if (fit >= 0.78)
              void instance.fitView({ padding: 0.05, maxZoom: 1 });
            else
              void instance.setCenter(layout.start.x, layout.start.y, {
                zoom: 0.86,
              });
          }}
          minZoom={0.05}
          maxZoom={2.5}
          proOptions={{ hideAttribution: true }}
          ariaLabelConfig={{
            'controls.zoomIn.ariaLabel': 'Увеличить',
            'controls.zoomOut.ariaLabel': 'Уменьшить',
            'controls.fitView.ariaLabel': 'Вписать схему',
          }}
        >
          <Background gap={22} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </section>
  );
}
