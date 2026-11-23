'use client';

import { Badge, Button, Group, Text, Title } from '@mantine/core';
import Link from 'next/link';
import { useState } from 'react';
import { ContentState } from '@/components/ui/content-state';
import { PageHeader } from '@/components/ui/page-header';
import styles from '@/components/ui/ui.module.css';

export default function Foundation({ title }: { title: string }) {
  const [retried, setRetried] = useState(false);
  return (
    <>
      <PageHeader
        title={title}
        description="Тема, компоненты и обратная связь. Рабочая витрина для дальнейшей разработки Atlas."
        demo
      />
      <div className={styles.grid}>
        <section className={styles.card}>
          <Title order={3}>Компоненты в контексте</Title>
          <Text c="dimmed" size="sm" mt="sm" mb="lg">
            Вместо изолированных образцов — два сценария, которые можно
            попробовать.
          </Text>
          <Group>
            <Button component={Link} href="/ui/diagram">
              Демо схемы
            </Button>
            <Button component={Link} href="/ui/form" variant="default">
              Демо формы
            </Button>
          </Group>
        </section>
        <section className={styles.card}>
          <Title order={3}>Тихий фон. Ясный акцент.</Title>
          <div className={styles.swatches} aria-hidden="true">
            {['surface', 'well', 'text', 'accent'].map((token) => (
              <span
                key={token}
                className={styles.swatch}
                style={{ background: `var(--atlas-${token})` }}
              />
            ))}
          </div>
          <Text c="dimmed" size="sm">
            Halvar · карточки 12px · поля 40px · иконки Phosphor
          </Text>
          <Group mt="md">
            <Badge color="gray">Нейтральное состояние</Badge>
            <Badge color="teal" data-color="teal">
              Демонстрация
            </Badge>
          </Group>
        </section>
      </div>
      <Text className={styles.sectionLabel}>
        Состояния содержимого · демонстрационные примеры
      </Text>
      <div className={styles.grid}>
        <section className={styles.card}>
          <ContentState
            kind="loading"
            title="Загружаем данные"
            description="Пример ожидания. Основная навигация остаётся доступной."
          />
        </section>
        <section className={styles.card}>
          <ContentState
            kind="empty"
            title="Пока ничего нет"
            description="Здесь появятся объекты. Пустое состояние объясняет следующий шаг."
          />
        </section>
        <section className={styles.card}>
          <ContentState
            kind={retried ? 'success' : 'error'}
            title={retried ? 'Демо-повтор выполнен' : 'Не удалось загрузить'}
            description={
              retried
                ? 'Пример успешного результата. Сетевой запрос не выполнялся.'
                : 'Пример ошибки. Повтор покажет успешное состояние без обращения к серверу.'
            }
            onRetry={retried ? undefined : () => setRetried(true)}
          />
          {retried && (
            <Button variant="subtle" onClick={() => setRetried(false)}>
              Показать ошибку снова
            </Button>
          )}
        </section>
        <section className={styles.card}>
          <ContentState
            kind="success"
            title="Проверка завершена"
            description="Пример обратной связи: результат остаётся на странице и не зависит от уведомления."
          />
        </section>
      </div>
    </>
  );
}
