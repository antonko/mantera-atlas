import { DiagramDemo } from '@/components/demos/diagram-demo';
import { PageHeader } from '@/components/ui/page-header';

const title = 'Демо схемы';
export const metadata = { title };

export default function DiagramPage() {
  return (
    <>
      <PageHeader
        title={title}
        description="Исследуйте связи: перемещайте блоки, меняйте масштаб и находите удобную раскладку. Все данные — примеры."
        demo
      />
      <DiagramDemo />
    </>
  );
}
