'use client';
import '@xyflow/react/dist/style.css';
import {
  ActionIcon,
  Button,
  Group,
  Text,
  useComputedColorScheme,
} from '@mantine/core';
import { useMounted } from '@mantine/hooks';
import { CornersInIcon } from '@phosphor-icons/react/dist/ssr/CornersIn';
import { CornersOutIcon } from '@phosphor-icons/react/dist/ssr/CornersOut';
import {
  applyNodeChanges,
  Background,
  BaseEdge,
  Controls,
  type EdgeProps,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  type ReactFlowInstance,
  type Viewport,
  ViewportPortal,
} from '@xyflow/react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ObjectIcon } from '@/components/catalog/object-icon';
import {
  dataResourceKindLabels,
  runtimeLabels,
  serviceKindLabels,
  serviceWebExposureLabels,
} from '@/components/cloud-accounts/labels';
import styles from '@/components/demos/demos.module.css';
import { entityPaths } from '@/server/domain/catalog-schema';
import type {
  DiagramLayout,
  DiagramObject,
  DiagramRelation,
  Point,
  ServicePlacement,
} from '@/server/domain/diagram-layout';
import { hostGroupKey } from '@/server/domain/host-group';
import { height, width } from './positions';
import css from './product-diagram.module.css';
import { route, svgPath } from './route';

type Card = Node<DiagramObject, 'card'>;
type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; message: string; conflict: boolean };

function caption(data: DiagramObject) {
  if (data.kind === 'ExternalDependency') return 'Внешняя система';
  if (data.kind === 'DataResource')
    return data.data_kind
      ? dataResourceKindLabels[data.data_kind]
      : 'Хранилище';
  const kind = data.service_kind
    ? serviceKindLabels[data.service_kind]
    : 'Сервис';
  if (data.center || data.member)
    return data.web_exposure === 'public' ? `${kind} · Публичный` : kind;
  return `${kind} · ${data.product_name ?? 'без продукта'}`;
}
function serverLabel(placements: ServicePlacement[]) {
  const unique = new Map(
    placements.map((item) => [
      `${item.kind}:${item.id}:${item.runtime ?? ''}`,
      item,
    ]),
  );
  return [...unique.values()]
    .toSorted(
      (a, b) => a.name.localeCompare(b.name, 'ru') || a.id.localeCompare(b.id),
    )
    .map((item) =>
      item.runtime
        ? `${item.name} · ${runtimeLabels[item.runtime]}`
        : item.name,
    )
    .join(', ');
}
const variants = {
  ExternalDependency: css.external,
  DataResource: css.storage,
  Service: css.service,
};
function href(data: DiagramObject) {
  const path = `${entityPaths[data.kind]}/${data.slug}`;
  return data.kind === 'Service' ? `${path}?tab=diagram` : path;
}
function CardNode({ data, selected }: NodeProps<Card>) {
  const [first, ...rest] = data.links;
  const variant =
    data.kind === 'Service' && !data.member ? css.foreign : variants[data.kind];
  return (
    <div
      className={`${css.card} ${variant} ${data.center ? css.center : ''} ${data.kind !== 'Service' || data.web_exposure !== 'public' ? css.closed : ''} ${selected ? css.selected : ''}`}
    >
      <Handle
        className={css.handle}
        type="target"
        position={Position.Left}
        isConnectable={false}
      />
      <span
        className={css.mark}
        title={
          data.web_exposure
            ? serviceWebExposureLabels[data.web_exposure]
            : undefined
        }
      >
        <ObjectIcon type={data.kind} size={18} />
      </span>
      <span className={css.copy}>
        <Link title={data.name} className={css.name} href={href(data)}>
          {data.name}
        </Link>
        <span className={css.kind} title={caption(data)}>
          {caption(data)}
        </span>
        {first && (
          <span className={css.links}>
            <a
              className={`${css.link} nodrag nopan`}
              href={first.url}
              target="_blank"
              rel="noopener noreferrer"
              title={first.url}
            >
              {first.title}
            </a>
            {rest.length > 0 && (
              <span
                className={css.more}
                title={rest.map((link) => link.title).join(', ')}
              >
                +{rest.length}
              </span>
            )}
          </span>
        )}
      </span>
      <Handle
        className={css.handle}
        type="source"
        position={Position.Right}
        isConnectable={false}
      />
    </div>
  );
}
const nodeTypes = { card: CardNode };
const relationLabels = {
  depends_on: 'зависит от',
  integrates_with: 'интегрируется',
  uses: 'использует',
};
const edgeTypes = {
  routed: ({ data, markerEnd, style }: EdgeProps) => (
    <BaseEdge markerEnd={markerEnd} style={style} path={String(data?.path)} />
  ),
};
export function DiagramCanvas({
  id,
  label,
  summary,
  frame,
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
  frame?: string;
  objects: DiagramObject[];
  relations: DiagramRelation[];
  initial: Record<string, Point>;
  automatic?: Record<string, Point>;
  viewport?: Viewport;
  revision: number;
  save: (
    id: string,
    revision: number,
    layout: DiagramLayout,
  ) => Promise<SaveResult>;
  arrange: (id: string) => Promise<Record<string, Point>>;
}) {
  const [nodes, setNodes] = useState<Card[]>(() =>
    objects.map((data) => ({
      id: data.id,
      type: 'card',
      data,
      position: initial[data.id],
      width,
      height,
      ariaLabel: data.placements?.length
        ? `${data.name}, ${serverLabel(data.placements)}`
        : data.name,
    })),
  );
  const flow = useRef<ReactFlowInstance<Card> | null>(null);
  const positions = useRef(initial);
  const version = useRef(revision),
    pending = useRef<DiagramLayout | null>(null),
    saving = useRef(false);
  const stage = useRef<HTMLElement>(null);
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [failed, setFailed] = useState(false);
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
  const scheme = useComputedColorScheme('light');
  const mounted = useMounted();
  async function persist(view?: Viewport) {
    const camera = view ?? flow.current?.getViewport();
    if (!camera || conflict) return;
    pending.current = { positions: positions.current, viewport: camera };
    if (saving.current) return;
    saving.current = true;
    setMessage('Сохранение…');
    setFailed(false);
    try {
      while (pending.current) {
        const snapshot = pending.current;
        pending.current = null;
        const result = await save(id, version.current, snapshot);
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
  const selected = nodes.find((n) => n.selected)?.id;
  const edges = useMemo(() => {
    const locations = Object.fromEntries(nodes.map((n) => [n.id, n.position]));
    const names = Object.fromEntries(nodes.map((n) => [n.id, n.data.name]));
    const boxes = nodes.map((n) => n.position);
    const ports = (
      side: 'source' | 'target',
      opposite: 'source' | 'target',
    ) => {
      const groups = Map.groupBy(relations, (relation) => relation[side]);
      const offsets = new Map<DiagramRelation, number>();
      for (const group of groups.values()) {
        group.sort(
          (a, b) =>
            locations[a[opposite]].y - locations[b[opposite]].y ||
            locations[a[opposite]].x - locations[b[opposite]].x,
        );
        const spacing = Math.min(18, (height - 24) / group.length);
        group.forEach((relation, index) => {
          offsets.set(
            relation,
            height / 2 + (index - (group.length - 1) / 2) * spacing,
          );
        });
      }
      return offsets;
    };
    const outgoing = ports('source', 'target');
    const incoming = ports('target', 'source');
    const previous: Point[][] = [];
    return relations.map((r) => {
      const source = locations[r.source];
      const target = locations[r.target];
      const path = route(
        { x: source.x + width, y: source.y + (outgoing.get(r) ?? height / 2) },
        { x: target.x, y: target.y + (incoming.get(r) ?? height / 2) },
        boxes,
        previous,
      );
      previous.push(path);
      const active = r.source === selected || r.target === selected;
      return {
        id: `${r.relation}:${r.source}:${r.target}`,
        ...r,
        ariaLabel: `${names[r.source]} → ${names[r.target]} (${relationLabels[r.relation]})`,
        type: 'routed',
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: active ? 'var(--diagram-edge-active)' : 'var(--diagram-edge)',
        },
        data: {
          path: svgPath(path),
        },
        style: {
          stroke: active ? 'var(--diagram-edge-active)' : 'var(--diagram-edge)',
          strokeWidth: active ? 1.5 : 1.25,
          opacity: selected && !active ? 0.35 : 1,
        },
      };
    });
  }, [nodes, relations, selected]);
  const members = nodes.filter((n) => n.data.member);
  const hostFrames = [
    ...Map.groupBy(nodes, (node) => hostGroupKey(node.data)),
  ].flatMap(([key, group]) => {
    if (!key || !group) return [];
    const x = Math.min(...group.map((node) => node.position.x)) - 24;
    const y = Math.min(...group.map((node) => node.position.y)) - 56;
    return [
      {
        key,
        label: serverLabel(group.flatMap((node) => node.data.placements ?? [])),
        x,
        y,
        width:
          Math.max(...group.map((node) => node.position.x)) + width + 24 - x,
        height:
          Math.max(...group.map((node) => node.position.y)) + height + 24 - y,
      },
    ];
  });
  const bounds =
    frame && members.length > 0
      ? {
          x: Math.min(...members.map((n) => n.position.x)) - 24,
          y: Math.min(...members.map((n) => n.position.y)) - 56,
        }
      : null;
  return (
    <section
      ref={stage}
      className={`${styles.diagramCard} ${css.stage} ${expanded ? css.open : ''}`}
      aria-label={label}
    >
      <div className={styles.diagramToolbar}>
        <Text size="sm">{summary}</Text>
        <Group gap="xs">
          <Text size="sm" role="status">
            {message}
          </Text>
          {failed && (
            <Button
              variant="light"
              onClick={() =>
                conflict ? window.location.reload() : void persist()
              }
            >
              {conflict ? 'Загрузить версию' : 'Повторить'}
            </Button>
          )}
          <Button
            variant="default"
            size="xs"
            loading={arranging}
            disabled={conflict}
            onClick={async () => {
              setArranging(true);
              try {
                const next = automatic ?? (await arrange(id));
                if (
                  objects.some((n) => !next[n.id]) ||
                  Object.keys(next).length !== objects.length
                ) {
                  setConflict(true);
                  setFailed(true);
                  setMessage(
                    'Состав схемы изменился. Загрузите актуальную версию.',
                  );
                  return;
                }
                positions.current = next;
                setNodes((ns) =>
                  ns.map((n) => ({ ...n, position: next[n.id] })),
                );
                await flow.current?.fitView({ padding: 0.22, maxZoom: 1 });
                await persist();
              } catch {
                setMessage(
                  'Не удалось разместить блоки. Повторите авторазмещение.',
                );
              } finally {
                setArranging(false);
              }
            }}
          >
            Авторазмещение
          </Button>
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
      <div className={`${styles.canvas} ${css.canvas}`}>
        <ReactFlow<Card>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={(instance) => {
            flow.current = instance;
            if (!viewport) void instance.fitView({ padding: 0.22, maxZoom: 1 });
          }}
          onNodesChange={(changes) => {
            const moves = changes.filter(
              (c) => c.type === 'position' && c.position,
            );
            if (moves.length) {
              const next = { ...positions.current };
              for (const c of moves)
                if (c.type === 'position' && c.position)
                  next[c.id] = c.position;
              positions.current = next;
            }
            setNodes((ns) => applyNodeChanges(changes, ns));
            if (moves.some((c) => c.type === 'position' && !c.dragging))
              void persist();
          }}
          onMoveEnd={(event, v) => {
            if (event) void persist(v);
          }}
          nodesConnectable={false}
          edgesReconnectable={false}
          deleteKeyCode={null}
          multiSelectionKeyCode={null}
          nodesDraggable={!conflict && !arranging}
          colorMode={mounted ? scheme : 'light'}
          defaultViewport={viewport}
          fitViewOptions={{ padding: 0.16 }}
          minZoom={0.05}
          maxZoom={3}
          ariaLabelConfig={{
            'controls.zoomIn.ariaLabel': 'Увеличить',
            'controls.zoomOut.ariaLabel': 'Уменьшить',
            'controls.fitView.ariaLabel': 'Вписать схему',
            'node.a11yDescription.default':
              'Стрелки перемещают выбранный блок.',
          }}
        >
          {(bounds || hostFrames.length > 0) && (
            <ViewportPortal>
              {bounds && frame && (
                <div
                  aria-hidden="true"
                  className={css.boundary}
                  style={{
                    left: bounds.x,
                    top: bounds.y,
                    width:
                      Math.max(...members.map((n) => n.position.x)) +
                      width +
                      24 -
                      bounds.x,
                    height:
                      Math.max(...members.map((n) => n.position.y)) +
                      height +
                      24 -
                      bounds.y,
                  }}
                >
                  <span title={frame}>{frame}</span>
                </div>
              )}
              {hostFrames.map((item) => (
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
            showInteractive={false}
            onZoomIn={() => requestAnimationFrame(() => void persist())}
            onZoomOut={() => requestAnimationFrame(() => void persist())}
            onFitView={() => requestAnimationFrame(() => void persist())}
          />
        </ReactFlow>
      </div>
    </section>
  );
}
