import { ContentState } from '@/components/ui/content-state';
export default function Loading() {
  return (
    <ContentState
      kind="loading"
      title="Загружаем каталог"
      description="Читаем записи"
    />
  );
}
