'use client';

import '@xyflow/react/dist/style.css';
import { Button, Group, Text, useComputedColorScheme } from '@mantine/core';
import { useMounted } from '@mantine/hooks';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { BuildingsIcon } from '@phosphor-icons/react/dist/ssr/Buildings';
import { CubeIcon } from '@phosphor-icons/react/dist/ssr/Cube';
import { DatabaseIcon } from '@phosphor-icons/react/dist/ssr/Database';
import { DiamondsFourIcon } from '@phosphor-icons/react/dist/ssr/DiamondsFour';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/ssr/UsersThree';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  type ReactFlowInstance,
  useNodesState,
} from '@xyflow/react';
import { useState } from 'react';
import styles from './demos.module.css';

type DemoNode = Node<{ label: string; kind: string; detail: string }, 'atlas'>;
const examples = [
  ['SHOP', 'Product', 'Интернет-магазин'],
  ['shop-web', 'Service', 'Веб-приложение'],
  ['shop-api', 'Service', 'API магазина'],
  ['shop-web / prod', 'Deployment', 'prod · Kubernetes'],
  ['shop-api / prod', 'Deployment', 'prod · Kubernetes'],
  ['shop-api / stage', 'Deployment', 'stage · Kubernetes'],
  ['apps-prod', 'KubernetesCluster', 'Рабочий кластер'],
  ['apps-stage', 'KubernetesCluster', 'Тестовый кластер'],
  ['shop-db', 'DataResource', 'PostgreSQL · prod'],
  ['platform-team', 'Team', 'Команда платформы'],
];
// shortcut: фиксированная демо-раскладка без сохранения, заменить рецептами и View в продуктовой фиче схем.
const initialNodes: DemoNode[] = examples.map(
  ([label, kind, detail], index) => ({
    id: `demo-${index}`,
    type: 'atlas',
    data: { label, kind, detail },
    position: [
      { x: 0, y: 170 },
      { x: 330, y: 0 },
      { x: 330, y: 310 },
      { x: 660, y: 0 },
      { x: 660, y: 170 },
      { x: 660, y: 400 },
      { x: 1020, y: 40 },
      { x: 1020, y: 400 },
      { x: 1020, y: 220 },
      { x: 0, y: 410 },
    ][index],
    ariaLabel: `${kind}: ${label}`,
  }),
);
const edges = [
  [0, 1, 'содержит'],
  [0, 2, 'содержит'],
  [1, 3, 'развёрнут'],
  [2, 4, 'развёрнут'],
  [2, 5, 'развёрнут'],
  [3, 6, 'runs_on'],
  [4, 6, 'runs_on'],
  [5, 7, 'runs_on'],
  [4, 8, 'uses'],
  [9, 0, 'отвечает за'],
].map(([source, target, label], index) => ({
  id: `edge-${index}`,
  source: `demo-${source}`,
  target: `demo-${target}`,
  label: String(label),
  ariaLabel: `${examples[Number(source)][0]} → ${examples[Number(target)][0]}: ${label}`,
  type: 'smoothstep',
  markerEnd: { type: MarkerType.ArrowClosed },
  focusable: false,
}));

const typeIcons = {
  Product: CubeIcon,
  Service: DiamondsFourIcon,
  Deployment: RocketLaunchIcon,
  KubernetesCluster: BuildingsIcon,
  DataResource: DatabaseIcon,
  Team: UsersThreeIcon,
};

function AtlasNode({ data, selected }: NodeProps<DemoNode>) {
  const Icon = typeIcons[data.kind as keyof typeof typeIcons] ?? CubeIcon;
  return (
    <div className={`${styles.node} ${selected ? styles.selected : ''}`}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className={styles.nodeType}>
        <Icon size={18} aria-hidden="true" />
        {data.kind}
      </div>
      <div className={styles.nodeName}>{data.label}</div>
      <div className={styles.nodeDetail}>{data.detail}</div>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}
const nodeTypes = { atlas: AtlasNode };

export function DiagramDemo() {
  const scheme = useComputedColorScheme('light');
  const mounted = useMounted();
  const [nodes, setNodes, onNodesChange] =
    useNodesState<DemoNode>(initialNodes);
  const [flow, setFlow] = useState<ReactFlowInstance<DemoNode> | null>(null);
  const selected = nodes.find((node) => node.selected);
  return (
    <>
      <section
        className={styles.diagramCard}
        aria-label="Демонстрационная схема"
      >
        <div className={styles.diagramToolbar}>
          <div>
            <Text fw={500}>
              SHOP{' '}
              <Text span c="dimmed" size="sm">
                / пример окружения
              </Text>
            </Text>
            <Text size="sm" c="dimmed">
              10 блоков · демонстрационные связи
            </Text>
          </div>
          <Button
            variant="default"
            leftSection={
              <ArrowCounterClockwiseIcon size={18} aria-hidden="true" />
            }
            onClick={() => {
              setNodes(initialNodes);
              void flow?.fitView({ padding: 0.15 });
            }}
          >
            Сбросить раскладку
          </Button>
        </div>
        <div className={styles.canvas}>
          <ReactFlow<DemoNode>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onInit={setFlow}
            fitView
            fitViewOptions={{ padding: 0.15 }}
            minZoom={0.15}
            maxZoom={1.6}
            colorMode={mounted ? scheme : 'light'}
            nodesConnectable={false}
            edgesReconnectable={false}
            deleteKeyCode={null}
            aria-label="Схема SHOP: блоки можно перемещать"
            ariaLabelConfig={{
              'node.a11yDescription.default':
                'Нажмите Enter или пробел, чтобы выбрать блок, стрелки — перемещение, Escape — отмена выбора.',
              'node.a11yDescription.ariaLiveMessage': ({ x, y }) =>
                `Блок перемещён. Координаты: ${Math.round(x)}, ${Math.round(y)}`,
              'controls.ariaLabel': 'Управление схемой',
              'controls.zoomIn.ariaLabel': 'Увеличить',
              'controls.zoomOut.ariaLabel': 'Уменьшить',
              'controls.fitView.ariaLabel': 'Вписать схему',
              'handle.ariaLabel': 'Соединение',
            }}
          >
            <Background gap={24} size={1} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        <div className={styles.diagramNote}>
          <Text size="sm" role="status">
            {selected
              ? `Выбран ${selected.data.kind}: ${selected.data.label} · ${selected.data.detail}`
              : 'Перетащите блок. С клавиатуры: Tab до блока, Enter и стрелки.'}
          </Text>
          <Text size="sm" mt="xs">
            Только демо: раскладка сбрасывается при обновлении. Объекты и связи
            каталога не меняются.
          </Text>
        </div>
      </section>
      <Group mt="lg">
        <Text size="sm" fw={500}>
          Блоки примера
        </Text>
        <Text size="sm" c="dimmed">
          Доступны также списком
        </Text>
      </Group>
      <ul className={styles.nodeList}>
        {initialNodes.map((node) => (
          <li key={node.id}>
            {node.data.label} · {node.data.kind}
          </li>
        ))}
      </ul>
    </>
  );
}
