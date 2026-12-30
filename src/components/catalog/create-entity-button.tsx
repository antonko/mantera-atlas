'use client';

import { Button } from '@mantine/core';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { entityPaths, type ObjectType } from '@/server/domain/catalog-schema';

const CreateEntityEditor = dynamic(() =>
  import('@/components/hostings/entity-editor').then(
    (module) => module.CreateEntityEditor,
  ),
);

const labels = {
  Hosting: 'Создать площадку',
  Team: 'Создать команду',
  Environment: 'Создать окружение',
  Organization: 'Создать организацию',
  Product: 'Создать продукт',
  Service: 'Создать сервис',
  Host: 'Создать сервер',
  Repository: 'Создать репозиторий',
  KubernetesCluster: 'Создать Kubernetes-кластер',
  DataResource: 'Создать ресурс данных',
  ExternalSystem: 'Создать внешнюю систему',
} satisfies Record<ObjectType, string>;

export function CreateEntityButton({
  type,
  initialEnvironment,
}: {
  type: ObjectType;
  initialEnvironment?: string;
}) {
  const router = useRouter();
  const [opened, setOpened] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const savedSlug = useRef<string>(null);

  function closeEditor() {
    setOpened(false);
    if (savedSlug.current) {
      router.push(`${entityPaths[type]}/${savedSlug.current}`);
      savedSlug.current = null;
    } else {
      requestAnimationFrame(() =>
        trigger.current?.focus({ preventScroll: true }),
      );
    }
  }

  return (
    <>
      <Button
        ref={trigger}
        aria-haspopup="dialog"
        onClick={() => setOpened(true)}
      >
        {labels[type]}
      </Button>
      {opened && (
        <CreateEntityEditor
          initialEnvironment={initialEnvironment}
          type={type}
          title={labels[type]}
          onClose={closeEditor}
          onUpdate={(slug) => {
            savedSlug.current = slug;
          }}
        />
      )}
    </>
  );
}
