import { Handle, Position } from '@xyflow/react';
import Link from 'next/link';
import { ObjectIcon } from '@/components/catalog/object-icon';
import {
  dataResourceKindLabels,
  serviceKindLabels,
  serviceWebExposureLabels,
} from '@/components/hostings/labels';
import { entityPaths } from '@/server/domain/catalog-schema';
import type { DiagramCardData } from '@/server/domain/diagram-layout';
import css from './diagram-canvas.module.css';

function caption(data: DiagramCardData) {
  if (data.kind === 'ExternalSystem') return 'Внешняя система';
  if (data.kind === 'DataResource')
    return data.data_kind
      ? dataResourceKindLabels[data.data_kind]
      : 'Хранилище';
  const kind = data.service_kind
    ? serviceKindLabels[data.service_kind]
    : 'Сервис';
  if (data.member !== false || data.center)
    return data.web_exposure === 'public' ? `${kind} · Публичный` : kind;
  return `${kind} · ${data.product_name ?? 'без продукта'}`;
}
const variants = {
  ExternalSystem: css.external,
  DataResource: css.storage,
  Service: css.service,
};
function href(data: DiagramCardData) {
  const path = `${entityPaths[data.kind]}/${data.slug}`;
  return data.kind === 'Service'
    ? `${path}?tab=diagram&env=${data.environment ?? 'production'}`
    : path;
}
export function DiagramCard({
  data,
  selected,
}: {
  data: DiagramCardData;
  selected: boolean;
}) {
  const [first, ...rest] = data.links;
  const variant =
    data.kind === 'Service' && data.member === false
      ? css.foreign
      : variants[data.kind];
  return (
    <div
      data-kind={data.kind}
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
        <Link
          prefetch={false}
          title={data.name}
          className={`nodrag nopan ${css.name}`}
          href={href(data)}
        >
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
