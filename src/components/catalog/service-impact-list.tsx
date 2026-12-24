'use client';

import { Anchor, Badge, Group, Stack, Text, Title } from '@mantine/core';
import { WarningIcon } from '@phosphor-icons/react/dist/ssr/Warning';
import Link from 'next/link';
import { ContentState } from '@/components/ui/content-state';
import ui from '@/components/ui/ui.module.css';
import { entityPaths } from '@/server/domain/catalog-schema';
import type { ImpactNode, ServiceImpact } from '@/server/domain/service-impact';
import styles from './object.module.css';
import { ObjectIcon } from './object-icon';

function teamLabel(team: ImpactNode['team']) {
  return team ? `Команда: ${team.name}` : 'команда не назначена';
}

function ImpactBadges({ node }: { node: ImpactNode }) {
  return (
    <Group gap={6}>
      <Badge color="yellow">потенциально затронуто</Badge>
      <Badge color="gray">{node.strength}</Badge>
    </Group>
  );
}

function ImpactMeta({ node }: { node: ImpactNode }) {
  return (
    <span className={styles.rowMeta}>
      Путь: {node.path.join(' → ')}
      {' · '}
      {teamLabel(node.team)}
    </span>
  );
}

export function ServiceImpactList({ impact }: { impact: ServiceImpact }) {
  return (
    <Stack gap="lg">
      <section className={ui.card} aria-labelledby="impact-source">
        <Title order={2} id="impact-source" className={styles.sectionTitle}>
          <WarningIcon size={20} aria-hidden="true" />
          {impact.source.name}
        </Title>
        <Group gap="xs" mt="sm">
          <Badge color="red">источник отказа</Badge>
          {impact.source.archived ? <Badge color="gray">В архиве</Badge> : null}
        </Group>
        <Text mt="sm">{teamLabel(impact.source.team)}</Text>
      </section>
      {impact.groups.length === 0 ? (
        <ContentState
          kind="empty"
          title="Отказ никого не затрагивает"
          description={`По каталогу от «${impact.source.name}» не зависит ни один действующий сервис, и у него нет продукта.`}
        />
      ) : (
        impact.groups.map((group) => {
          const key = group.product?.id ?? 'unowned';
          const heading = `${key}-heading`;
          return (
            <section key={key} className={ui.card} aria-labelledby={heading}>
              {group.product ? (
                <Anchor
                  component={Link}
                  href={`${entityPaths.Product}/${group.product.slug}`}
                  className={styles.linkRow}
                >
                  <ObjectIcon type="Product" />
                  <span className={styles.rowText}>
                    <span id={heading} className={styles.rowName}>
                      {group.product.name}
                    </span>
                    <ImpactMeta node={group.product} />
                    <ImpactBadges node={group.product} />
                  </span>
                </Anchor>
              ) : (
                <Title order={2} id={heading} className={styles.sectionTitle}>
                  Без продукта
                </Title>
              )}
              {group.services.length > 0 ? (
                <ul className={styles.linkList}>
                  {group.services.map((service) => (
                    <li key={service.id + service.environment}>
                      <Anchor
                        component={Link}
                        href={`${entityPaths.Service}/${service.slug}?env=${service.environment}`}
                        className={styles.linkRow}
                      >
                        <ObjectIcon type="Service" />
                        <span className={styles.rowText}>
                          <span className={styles.rowName}>{service.name}</span>
                          <ImpactMeta node={service} />
                          <ImpactBadges node={service} />
                        </span>
                      </Anchor>
                    </li>
                  ))}
                </ul>
              ) : (
                <Text c="dimmed" mt="sm">
                  Другие сервисы этого продукта не зависят от источника.
                </Text>
              )}
            </section>
          );
        })
      )}
    </Stack>
  );
}
