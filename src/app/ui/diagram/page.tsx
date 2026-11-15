import { DiagramDemo } from '../../../components/demos/diagram-demo';
import { PageHeader } from '../../../components/ui/page-header';

export default function DiagramPage() {
  return (
    <>
      <PageHeader
        title="Демо схемы"
        description="Исследуйте связи: перемещайте блоки, меняйте масштаб и находите удобную раскладку. Все данные — примеры."
        demo
      />
      <DiagramDemo />
    </>
  );
}
