'use client';
import type { Viewport } from '@xyflow/react';
import {
  arrangeServiceDiagram,
  saveServiceDiagram,
} from '@/app/services/diagram-actions';
import type {
  DiagramObject,
  DiagramRelation,
  Point,
} from '@/server/domain/diagram-layout';
import { DiagramCanvas } from './diagram-canvas';

export function ServiceDiagram({
  id,
  objects,
  relations,
  initial,
  automatic,
  viewport,
  revision,
}: {
  id: string;
  objects: DiagramObject[];
  relations: DiagramRelation[];
  initial: Record<string, Point>;
  automatic?: Record<string, Point>;
  viewport?: Viewport;
  revision: number;
}) {
  const count = (kind: DiagramObject['kind']) =>
    objects.filter((object) => object.kind === kind).length;
  return (
    <DiagramCanvas
      id={id}
      label="Схема сервиса"
      summary={`Зависимости · ${objects.filter((object) => object.kind === 'Service' && !object.center).length}　 Хранилища · ${count('DataResource')}　 Внешние · ${count('ExternalDependency')}`}
      objects={objects}
      relations={relations}
      initial={initial}
      automatic={automatic}
      viewport={viewport}
      revision={revision}
      save={saveServiceDiagram}
      arrange={arrangeServiceDiagram}
    />
  );
}
