'use client';
import '@xyflow/react/dist/style.css';
import { Button, NativeSelect } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import {
  Background,
  Controls,
  type Edge,
  MarkerType,
  type Node,
  Position,
  ReactFlow,
} from '@xyflow/react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { ObjectIcon } from '@/components/catalog/object-icon';
import type {
  ArchitectureMap,
  ArchitectureNode,
} from '@/server/domain/architecture';
import { entityLabels, entityPaths } from '@/server/domain/catalog-schema';
import styles from './page.module.css';

const relations = {
  hosted_in: 'Размещён на',
  runs_on: 'Работает на',
  part_of: 'Входит в',
  uses: 'Использует',
  depends_on: 'Зависит от',
  integrates_with: 'Интеграция',
};
const plural = {
  Hosting: 'Площадки',
  Host: 'Серверы',
  KubernetesCluster: 'Кластеры',
  DataResource: 'Ресурсы данных',
  ExternalSystem: 'Внешние системы',
  Service: 'Сервисы',
  Product: 'Продукты',
};
type Kind = ArchitectureNode['kind'];

function makeDiagram(
  graph: ArchitectureMap,
  focus: string,
  wide: boolean,
  narrow: boolean,
  select: (id: string) => void,
) {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const objects = new Map(graph.nodes.map((n) => [n.id, n]));
  function add(
    id: string,
    target: string,
    kind: Kind,
    name: string,
    caption: string,
    column: number,
    row: number,
  ) {
    nodes.push({
      id,
      position: { x: column * (focus ? 350 : narrow ? 178 : 252), y: row * 78 },
      style: { width: narrow && !focus ? 153 : 210 },
      className:
        id === focus || (!focus && kind === 'Hosting')
          ? `${styles.node} ${styles.focus}`
          : styles.node,
      ariaLabel: `${name}, ${caption}`,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        label: (
          <button
            type="button"
            className={`nopan nodrag ${styles.content}`}
            onClick={() => select(target)}
            aria-label={`${name}, ${caption}`}
          >
            <span className={styles.icon}>
              <ObjectIcon type={kind} />
            </span>
            <span className={styles.copy}>
              <small>{caption}</small>
              <strong title={name}>{name}</strong>
            </span>
          </button>
        ),
      },
    });
  }
  function edge(source: string, target: string, label?: string) {
    edges.push({
      id: JSON.stringify([source, target, label]),
      source,
      target,
      label,
      type: 'default',
      markerEnd: { type: MarkerType.ArrowClosed },
      ariaLabel: label,
    });
  }
  const center = objects.get(focus);
  if (center) {
    const incoming = graph.edges.filter((e) => e.target === focus);
    const outgoing = graph.edges.filter((e) => e.source === focus);
    add(
      focus,
      focus,
      center.kind,
      center.name,
      entityLabels[center.kind],
      0,
      0,
    );
    for (const [list, side] of [
      [incoming, -1],
      [outgoing, 1],
    ] as const) {
      list.forEach((e, i) => {
        const n = objects.get(side === 1 ? e.target : e.source);
        if (!n) return;
        const id = `${side}/${i}`;
        add(
          id,
          n.id,
          n.kind,
          n.name,
          entityLabels[n.kind],
          side,
          i - (list.length - 1) / 2,
        );
        edge(
          side === 1 ? focus : id,
          side === 1 ? id : focus,
          relations[e.relation],
        );
      });
    }
  } else {
    const heights = wide ? [0, 0] : [0];
    for (const site of graph.nodes.filter((n) => n.kind === 'Hosting')) {
      const lane = heights.indexOf(Math.min(...heights));
      const row = heights[lane];
      const column = lane * 2.15;
      const groups = graph.groups.filter((g) => g.site === site.id);
      add(
        site.id,
        site.id,
        site.kind,
        site.name,
        'Площадка',
        column + 1,
        row + Math.max(0, groups.length - 1) / 2,
      );
      for (const [i, g] of groups.entries()) {
        add(
          g.id,
          g.id,
          g.kind,
          `${plural[g.kind]} · ${g.members.length}`,
          'Размещение',
          column,
          row + i,
        );
        edge(g.id, site.id);
      }
      heights[lane] += Math.max(1, groups.length) + 0.4;
    }
    for (const [i, g] of graph.groups.filter((g) => !g.site).entries()) {
      add(
        g.id,
        g.id,
        g.kind,
        `${plural[g.kind]} · ${g.members.length}`,
        g.kind === 'ExternalSystem'
          ? 'Вне инфраструктуры'
          : 'Размещение не указано',
        i % (heights.length * 2),
        Math.max(...heights) + Math.floor(i / (heights.length * 2)),
      );
    }
  }
  return { nodes, edges };
}

export function ArchitectureDiagram({ graph }: { graph: ArchitectureMap }) {
  const wide = !!useMediaQuery('(min-width: 1150px)');
  const narrow = !!useMediaQuery('(max-width: 600px)');
  const [focus, setFocus] = useState('');
  const [groupId, setGroup] = useState('');
  const center = graph.nodes.find((n) => n.id === focus);
  const group = graph.groups.find((g) => g.id === groupId);
  const members = useMemo(() => new Set(group?.members), [group]);
  const select = useCallback(
    (id: string) => {
      const g = graph.groups.find((g) => g.id === id);
      setGroup(g?.id ?? '');
      setFocus(g?.members[0] ?? id);
    },
    [graph.groups],
  );
  const diagram = useMemo(
    () => makeDiagram(graph, focus, wide, narrow, select),
    [graph, focus, wide, narrow, select],
  );
  return (
    <section className={styles.panel} aria-label="Общая схема архитектуры">
      <div className={styles.toolbar}>
        <Button variant="light" onClick={() => select('')} disabled={!focus}>
          Общий вид
        </Button>
        <NativeSelect
          aria-label="Объект схемы"
          value={focus}
          onChange={(e) => setFocus(e.currentTarget.value)}
          className={styles.select}
        >
          {!group && <option value="">Все площадки</option>}
          {Object.entries(plural).map(([kind, label]) => {
            const options = graph.nodes.filter(
              (n) => n.kind === kind && (!group || members.has(n.id)),
            );
            return options.length ? (
              <optgroup key={kind} label={label}>
                {options.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </NativeSelect>
        {center && (
          <Link href={`${entityPaths[center.kind]}/${center.slug}`}>
            Открыть карточку
          </Link>
        )}
      </div>
      <div className={styles.canvas}>
        <ReactFlow
          key={JSON.stringify([focus, wide, narrow])}
          {...diagram}
          fitView
          fitViewOptions={{ padding: 0.12, maxZoom: 1, minZoom: 0.45 }}
          minZoom={0.08}
          nodesDraggable={false}
          nodesConnectable={false}
          edgesFocusable={false}
          nodesFocusable={false}
          elementsSelectable={false}
          ariaLabelConfig={{
            'controls.zoomIn.ariaLabel': 'Увеличить',
            'controls.zoomOut.ariaLabel': 'Уменьшить',
            'controls.fitView.ariaLabel': 'Вписать схему',
          }}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={20} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className={styles.legend} aria-live="polite">
        {center
          ? 'Стрелка направлена от источника связи к цели. Выберите соседний объект для перехода.'
          : 'Стрелка указывает на площадку размещения. Выберите группу, чтобы увидеть её объекты.'}
      </div>
    </section>
  );
}
