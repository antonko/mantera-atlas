'use client';
import { useRouter } from 'next/navigation';
import { ContentState } from '../ui/content-state';
export function LoadError({ message }: { message: string }) {
  const router = useRouter();
  return (
    <ContentState
      kind="error"
      title="Не удалось загрузить данные"
      description={message}
      onRetry={() => router.refresh()}
    />
  );
}
