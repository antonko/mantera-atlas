'use client';

import { Button } from '@mantine/core';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useRef, useState } from 'react';
import { entityPaths, type ObjectType } from '@/server/domain/catalog-schema';

const CreateEntityEditor = dynamic(() =>
  import('@/components/cloud-accounts/account-editor').then(
    (module) => module.CreateEntityEditor,
  ),
);

const labels = {
  CloudAccount: 'Создать аккаунт',
  Team: 'Создать команду',
  Organization: 'Создать организацию',
  Product: 'Создать продукт',
  Service: 'Создать сервис',
  Host: 'Создать сервер',
  Repository: 'Создать репозиторий',
  KubernetesCluster: 'Создать Kubernetes-кластер',
  DataResource: 'Создать ресурс данных',
  ExternalDependency: 'Создать внешнюю зависимость',
} satisfies Record<ObjectType, string>;

export function CreateEntityButton({ type }: { type: ObjectType }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [opened, setOpened] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const savedSlug = useRef<string>(null);

  function closeEditor() {
    const url = new URL(window.location.href);
    if (url.searchParams.has('create')) {
      url.searchParams.delete('create');
      window.history.replaceState(null, '', url);
    }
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
      <Suspense fallback={null}>
        {(opened || searchParams.get('create') === '1') && (
          <CreateEntityEditor
            type={type}
            title={labels[type]}
            onClose={closeEditor}
            onUpdate={(slug) => {
              savedSlug.current = slug;
            }}
          />
        )}
      </Suspense>
    </>
  );
}
