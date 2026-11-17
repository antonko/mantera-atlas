'use client';

import {
  Anchor,
  Badge,
  Button,
  Group,
  Stack,
  Tabs,
  Text,
  Title,
} from '@mantine/core';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { RelationsList } from '@/components/catalog/relations';
import type { Relations } from '@/server/domain/catalog';
import {
  type Entity,
  entityPaths,
  type ObjectType,
} from '@/server/domain/catalog-schema';
import { PageHeader } from '../ui/page-header';
import ui from '../ui/ui.module.css';
import styles from './accounts.module.css';
import { AccountHistory } from './history';
import { criticalityLabels, lifecycleLabels, providerLabels } from './labels';

const date = (value: string) =>
  new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Moscow',
  }).format(new Date(value));

export function AccountDetails({
  account,
  type = 'CloudAccount',
  relations,
}: {
  account: Entity;
  type?: ObjectType;
  relations?: Relations;
}) {
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab =
    requestedTab === 'relations' || requestedTab === 'history'
      ? requestedTab
      : 'overview';
  const relationCount =
    (relations?.incoming.length ?? 0) + (relations?.outgoing.length ?? 0);
  const information = (
    <section className={ui.card}>
      <Group justify="space-between" mb="md">
        <Title order={2}>Основная информация</Title>
        {account.archived_at && <Badge color="gray">В архиве</Badge>}
      </Group>
      <dl className={styles.details}>
        {'provider' in account && (
          <>
            <div>
              <dt>ID облака / аккаунта или логин</dt>
              <dd>
                <code>{account.account_identifier || 'Не указан'}</code>
              </dd>
            </div>
            <div>
              <dt>Юрлицо-плательщик</dt>
              <dd>{account.billing_entity || 'Не указано'}</dd>
            </div>
            <div>
              <dt>Площадка</dt>
              <dd>{providerLabels[account.provider]}</dd>
            </div>
          </>
        )}
        {'contact' in account && (
          <div>
            <dt>Контакт</dt>
            <dd>{account.contact || 'Не указан'}</dd>
          </div>
        )}
        {'hostname' in account && (
          <>
            <div>
              <dt>Вид сервера</dt>
              <dd>
                {account.kind === 'vm'
                  ? 'Виртуальная машина'
                  : account.kind === 'bare-metal'
                    ? 'Физический сервер'
                    : 'Не указан'}
              </dd>
            </div>
            <div>
              <dt>Hostname</dt>
              <dd>
                <code>{account.hostname || 'Не указан'}</code>
              </dd>
            </div>
            <div>
              <dt>IP-адреса</dt>
              <dd>
                {account.ip_addresses.length
                  ? account.ip_addresses.join(', ')
                  : 'Не указаны'}
              </dd>
            </div>
            <div>
              <dt>Стек</dt>
              <dd>
                {account.stack.length
                  ? account.stack
                      .map((item) => `${item.name} ${item.version}`)
                      .join(', ')
                  : 'Не указан'}
              </dd>
            </div>
            <div>
              <dt>Папка / проект / сеть</dt>
              <dd>{account.cloud_scope || 'Не указана'}</dd>
            </div>
          </>
        )}
        {type !== 'Team' && (
          <div>
            <dt>Состояние</dt>
            <dd>{lifecycleLabels[account.lifecycle]}</dd>
          </div>
        )}
        <div>
          <dt>Slug</dt>
          <dd>
            <code>{account.slug}</code>
          </dd>
        </div>
        {type !== 'Team' && (
          <div>
            <dt>Критичность</dt>
            <dd>
              {account.criticality
                ? criticalityLabels[account.criticality]
                : 'Не указана'}
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
  const description = (
    <section className={ui.card}>
      <Title order={2} mb="md">
        Описание
      </Title>
      <Text className={styles.description}>
        {account.description || 'Описание не указано'}
      </Text>
    </section>
  );
  const links = (
    <section className={ui.card}>
      <Stack gap="md">
        <Title order={2}>Ссылки</Title>
        {account.links.length ? (
          account.links.map((link, index) => (
            <Anchor
              // biome-ignore lint/suspicious/noArrayIndexKey: у ссылок нет ID, список только для чтения и без состояния
              key={index}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.name}
            >
              {link.title}
            </Anchor>
          ))
        ) : (
          <Text c="dimmed">Ссылки не указаны</Text>
        )}
      </Stack>
    </section>
  );
  const bindings = (
    <section className={ui.card}>
      <Title order={2} mb="md">
        Внешние привязки
      </Title>
      {account.external_bindings.length ? (
        <Stack gap="md">
          {account.external_bindings.map((binding) => (
            <div key={binding.id} className={styles.entry}>
              <dl className={styles.details}>
                <div>
                  <dt>Система</dt>
                  <dd>{binding.system}</dd>
                </div>
                <div>
                  <dt>Вид</dt>
                  <dd>{binding.kind || 'Не указан'}</dd>
                </div>
                <div>
                  <dt>Scope</dt>
                  <dd>{binding.scope || 'Не указан'}</dd>
                </div>
                <div>
                  <dt>Внешний ID</dt>
                  <dd>
                    <code>{binding.external_id}</code>
                  </dd>
                </div>
                <div>
                  <dt>Ссылка</dt>
                  <dd>
                    {binding.url ? (
                      <Anchor
                        href={binding.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {binding.url}
                      </Anchor>
                    ) : (
                      'Не указана'
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </Stack>
      ) : (
        <Text c="dimmed">Внешние привязки не указаны</Text>
      )}
    </section>
  );
  const metadata = (
    <section className={ui.card}>
      <Title order={2} mb="md">
        Служебные сведения
      </Title>
      <dl className={styles.details}>
        <div>
          <dt>UUID</dt>
          <dd>
            <code>{account.id}</code>
          </dd>
        </div>
        <div>
          <dt>Версия</dt>
          <dd>{account.revision}</dd>
        </div>
        <div>
          <dt>Создано (МСК)</dt>
          <dd>{date(account.created_at)}</dd>
        </div>
        <div>
          <dt>Обновлено (МСК)</dt>
          <dd>{date(account.updated_at)}</dd>
        </div>
        <div>
          <dt>Архив (МСК)</dt>
          <dd>
            {account.archived_at ? date(account.archived_at) : 'Не в архиве'}
          </dd>
        </div>
      </dl>
    </section>
  );
  const history = (
    <section className={ui.card}>
      <Title order={2} mb="md">
        История объекта
      </Title>
      <AccountHistory type={type} id={account.id} revision={account.revision} />
    </section>
  );
  return (
    <>
      <PageHeader title={account.name} preserveCase>
        <Group>
          <Button
            component={Link}
            href={`${entityPaths[type]}/${account.slug}/edit`}
          >
            Редактировать
          </Button>
        </Group>
      </PageHeader>
      <Tabs
        value={activeTab}
        keepMounted={false}
        onChange={(value) => {
          const url = new URL(window.location.href);
          if (value === 'overview') url.searchParams.delete('tab');
          else if (value) url.searchParams.set('tab', value);
          window.history.pushState(null, '', url);
        }}
      >
        <Tabs.List mb="lg" aria-label="Разделы объекта">
          <Tabs.Tab value="overview">Обзор</Tabs.Tab>
          <Tabs.Tab value="relations">Связи · {relationCount}</Tabs.Tab>
          <Tabs.Tab value="history">История</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="overview">
          <div className={styles.detailLayout}>
            <div className={ui.surfaceStack}>
              {information}
              {description}
              {links}
            </div>
            <aside
              className={`${ui.surfaceStack} ${styles.detailSidebar}`}
              aria-label="Служебные сведения"
            >
              {metadata}
            </aside>
          </div>
        </Tabs.Panel>
        <Tabs.Panel value="relations">
          <div className={ui.surfaceStack}>
            {relations && (
              <RelationsList
                data={relations}
                incomingOnly={type === 'Team'}
                grouped
              />
            )}
            {type !== 'Team' && bindings}
          </div>
        </Tabs.Panel>
        <Tabs.Panel value="history">{history}</Tabs.Panel>
      </Tabs>
    </>
  );
}
