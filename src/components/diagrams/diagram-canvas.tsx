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
  ViewportPortal,
} from '@xyflow/react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ObjectIcon } from '@/components/catalog/object-icon';
import {
  dataResourceKindLabels,
  serviceKindLabels,
  serviceWebExposureLabels,
} from '@/components/hostings/labels';
import { entityPaths } from '@/server/domain/catalog-schema';
import type {
  DiagramLayout,
  DiagramObject,
  DiagramRelation,
  Point,
} from '@/server/domain/diagram-layout';
import css from './diagram-canvas.module.css';
import { type DiagramFrame, placementLabel } from './frames';
import { frameBounds, height, width } from './positions';
import { routeRelations } from './route';

type Card = Node<DiagramObject, 'card'>;
type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; message: string; conflict: boolean };

function caption(data: DiagramObject) {
  if (data.kind === 'ExternalSystem') return 'Внешняя система';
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
const variants = {
  ExternalSystem: css.external,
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
// При масштабе до 1 эти поля вмещают заголовок и границы самой крайней рамки.
const fitOptions = {
  padding: { top: '68px', bottom: '36px', x: '36px' },
  maxZoom: 1,
} as const;
const nodeTypes = { card: CardNode };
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
        ? `${data.name}, ${placementLabel(data.placements)}`
        : data.name,
    })),
  );
  const flow = useRef<ReactFlowInstance<Card, RoutedEdge> | null>(null);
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
  const geometry = useMemo(() => {
    const locations = Object.fromEntries(nodes.map((n) => [n.id, n.position]));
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
  }, [nodes, relations, frames]);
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
        ariaLabel: `${names.get(relation.source)} → ${names.get(relation.target)} (${label})`,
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
                await flow.current?.fitView(fitOptions);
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
      <div className={css.canvas}>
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
            onZoomIn={() => requestAnimationFrame(() => void persist())}
            onZoomOut={() => requestAnimationFrame(() => void persist())}
            onFitView={() => requestAnimationFrame(() => void persist())}
          />
        </ReactFlow>
      </div>
    </section>
  );
}
