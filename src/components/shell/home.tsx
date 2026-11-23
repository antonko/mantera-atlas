'use client';

import { Badge, Button, Group, Text, Title } from '@mantine/core';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { GitBranchIcon } from '@phosphor-icons/react/dist/ssr/GitBranch';
import { PaletteIcon } from '@phosphor-icons/react/dist/ssr/Palette';
import { TextboxIcon } from '@phosphor-icons/react/dist/ssr/Textbox';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/page-header';
import styles from '@/components/ui/ui.module.css';

const demos = [
  {
    href: '/ui/diagram',
    title: 'Связи на одном полотне',
    description:
      'Десять блоков, направленные связи и свободная раскладка. Попробуйте перемещение и масштаб.',
    action: 'Открыть схему',
    icon: GitBranchIcon,
  },
  {
    href: '/ui/form',
    title: 'Внимание к деталям',
    description:
      'Поля, подсказки и понятные ошибки. Проверьте, как будет устроен ввод данных.',
    action: 'Открыть форму',
    icon: TextboxIcon,
  },
  {
    href: '/ui',
    title: 'Один визуальный язык',
    description:
      'Общие компоненты, состояния и две темы — основа для следующих экранов Atlas.',
    action: 'Посмотреть основу',
    icon: PaletteIcon,
  },
];

export default function Home({ title }: { title: string }) {
  return (
    <>
      <PageHeader
        title={title}
        description="Продукты, сервисы и инфраструктура. Одно пространство для понимания того, как всё связано."
      />
      <section
        className={`${styles.card} ${styles.hero}`}
        aria-labelledby="foundation-title"
      >
        <Group justify="space-between" mb="xl">
          <Badge color="gray">Основа Atlas</Badge>
          <Text size="sm" c="dimmed">
            01 / Рабочее пространство
          </Text>
        </Group>
        <Title order={2} id="foundation-title">
          Сначала — удобная среда.
          <br />
          Затем — ваши системы.
        </Title>
        <Text className={styles.heroText}>
          Сейчас можно познакомиться с интерфейсом: перемещать блоки на схеме,
          заполнять демоформу и переключать тему. Каталог и запись объектов
          появятся на следующих этапах.
        </Text>
        <Group>
          <Button
            component={Link}
            href="/ui/diagram"
            rightSection={<ArrowUpRightIcon size={18} aria-hidden="true" />}
          >
            Попробовать схему
          </Button>
          <Button component={Link} href="/ui/form" variant="default">
            Демо формы
          </Button>
        </Group>
        <div className={styles.divider} />
        <Text size="sm" c="dimmed">
          Демонстрационные данные временные. Изменения в демо не создают объекты
          каталога.
        </Text>
      </section>
      <Text className={styles.sectionLabel}>Познакомьтесь с интерфейсом</Text>
      <div className={styles.threeColumns}>
        {demos.map(({ href, title, description, action, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={`${styles.card} ${styles.cardLink}`}
          >
            <span className={styles.iconTile}>
              <Icon size={24} aria-hidden="true" />
            </span>
            <Title order={3}>{title}</Title>
            <Text size="sm" c="dimmed">
              {description}
            </Text>
            <span className={styles.linkText}>
              {action}
              <ArrowUpRightIcon size={18} aria-hidden="true" />
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
