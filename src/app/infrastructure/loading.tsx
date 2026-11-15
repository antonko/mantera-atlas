import { ContentState } from '../../components/ui/content-state';
export default function Loading() {
  return (
    <ContentState
      kind="loading"
      title="Загружаем аккаунты"
      description="Читаем данные каталога"
    />
  );
}
