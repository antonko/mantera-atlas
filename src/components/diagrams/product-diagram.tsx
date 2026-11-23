'use client';
import type { Viewport } from '@xyflow/react';
import { arrangeDiagram, saveDiagram } from '@/app/products/diagram-actions';
import type {
  DiagramObject,
  DiagramRelation,
  Point,
} from '@/server/domain/diagram-layout';
import { DiagramCanvas } from './diagram-canvas';

export function ProductDiagram({
  id,
  name,
  objects,
  relations,
  initial,
  automatic,
  viewport,
  revision,
}: {
  id: string;
  name: string;
  objects: DiagramObject[];
  relations: DiagramRelation[];
  initial: Record<string, Point>;
  automatic?: Record<string, Point>;
  viewport?: Viewport;
  revision: number;
}) {
  const services = objects.filter((object) => object.member).length;
  const storages = objects.filter(
    (object) => object.kind === 'DataResource',
  ).length;
  return (
    <DiagramCanvas
      id={id}
      label="Схема продукта"
      frame={name}
      summary={`Сервисы · ${services}　 Хранилища · ${storages}　 Внешние · ${objects.length - services - storages}　 Связи · ${relations.length}`}
      objects={objects}
      relations={relations}
      initial={initial}
      automatic={automatic}
      viewport={viewport}
      revision={revision}
      save={saveDiagram}
      arrange={arrangeDiagram}
    />
  );
}
