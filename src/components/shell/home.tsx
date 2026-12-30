import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import Link from 'next/link';
import { ObjectIcon } from '@/components/catalog/object-icon';
import { catalogTitles } from '@/components/catalog/page-metadata';
import uiStyles from '@/components/ui/ui.module.css';
import type {
  readOverviewCounts,
  readRecentlyChangedObjects,
} from '@/server/db/overview';
import {
  entityLabels,
  entityPaths,
  type ObjectType,
} from '@/server/domain/catalog-schema';
import styles from './home.module.css';

const groups = [
  { title: 'Продукты и сервисы', types: ['Product', 'Service', 'Repository'] },
  {
    title: 'Инфраструктура',
    types: ['Environment', 'Hosting', 'Host', 'KubernetesCluster'],
  },
  { title: 'Данные и интеграции', types: ['DataResource', 'ExternalSystem'] },
  { title: 'Команды и организации', types: ['Team', 'Organization'] },
] satisfies { title: string; types: ObjectType[] }[];

const eventTime = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Moscow',
});
const number = new Intl.NumberFormat('ru-RU');

export default function Home({
  overview: { counts, attention },
  recentObjects,
}: {
  overview: Awaited<ReturnType<typeof readOverviewCounts>>;
  recentObjects: Awaited<ReturnType<typeof readRecentlyChangedObjects>>;
}) {
  const attentionTotal = Object.values(counts).reduce(
    (total, count) => total + count.attention_total,
    0,
  );

  return (
    <div className={styles.overview}>
      <section aria-labelledby="catalog-counts">
        <h2 className={styles.catalogHeading} id="catalog-counts">
          Каталог
        </h2>
        <div className={styles.counts}>
          {groups.map(({ title, types }) => (
            <div
              key={title}
              className={`${uiStyles.card} ${styles.countGroup}`}
            >
              <h3>{title}</h3>
              <ul className={styles.rows}>
                {types.map((type) => (
                  <li key={type}>
                    <Link
                      href={`${entityPaths[type]}?archive=active`}
                      className={styles.countLink}
                    >
                      <span>{catalogTitles[type]}</span>
                      <strong>{number.format(counts[type]?.total ?? 0)}</strong>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <div className={styles.activity}>
        <section
          className={`${uiStyles.card} ${styles.panel}`}
          aria-labelledby="recent-objects"
        >
          <div className={styles.header}>
            <h2 id="recent-objects">Недавно изменённые объекты</h2>
            <Link href="/changes" className={styles.headerLink}>
              Весь журнал <ArrowRightIcon size={16} aria-hidden="true" />
            </Link>
          </div>
          {recentObjects.length ? (
            <ol className={styles.rows}>
              {recentObjects.map((object) => {
                const { object_type: type } = object;
                return (
                  <li key={`${type}:${object.id}`} className={styles.event}>
                    <span className={styles.objectIcon}>
                      <ObjectIcon type={type} size={18} />
                    </span>
                    <div className={styles.details}>
                      <Link
                        className={styles.name}
                        href={`${entityPaths[type]}/${object.slug}`}
                      >
                        {object.name}
                      </Link>
                      <div className={styles.meta}>{entityLabels[type]}</div>
                    </div>
                    <div className={styles.eventMeta}>
                      <time dateTime={object.occurred_at.toISOString()}>
                        {eventTime.format(object.occurred_at)} МСК
                      </time>
                      <span>
                        {object.actor_label ??
                          (object.actor_kind === 'system'
                            ? 'Система'
                            : 'Сотрудник')}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className={styles.empty}>В каталоге пока нет изменений.</p>
          )}
        </section>

        <section
          className={`${uiStyles.card} ${styles.panel}`}
          aria-labelledby="needs-attention"
        >
          <div className={styles.header}>
            <h2 id="needs-attention">
              <WarningCircleIcon
                size={22}
                aria-hidden="true"
                className={styles.warning}
              />
              Требуют внимания
            </h2>
            <span className={styles.attentionCount}>
              {number.format(attentionTotal)}
            </span>
          </div>
          {attention.length ? (
            <ul className={styles.rows}>
              {attention.map((item) => {
                const { object_type: type } = item;
                return (
                  <li key={item.id}>
                    <Link
                      href={`${entityPaths[type]}/${item.slug}`}
                      className={styles.attentionLink}
                    >
                      <span className={styles.details}>
                        <span className={styles.name}>{item.name}</span>
                        <span className={styles.meta}>
                          {entityLabels[type]}
                        </span>
                        {item.attention_note && (
                          <span className={styles.note}>
                            {item.attention_note}
                          </span>
                        )}
                      </span>
                      <ArrowRightIcon size={16} aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={styles.empty}>
              Среди объектов вне архива нет отмеченных.
            </p>
          )}
          {attentionTotal > attention.length && (
            <div className={styles.attentionMore}>
              <p>Все отмеченные по разделам</p>
              <ul>
                {groups
                  .flatMap(({ types }) => types)
                  .map((type) => {
                    const count = counts[type]?.attention_total;
                    return count ? (
                      <li key={type}>
                        <Link
                          href={`${entityPaths[type]}?archive=active&attention=required`}
                        >
                          {catalogTitles[type]} · {number.format(count)}
                        </Link>
                      </li>
                    ) : null;
                  })}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
