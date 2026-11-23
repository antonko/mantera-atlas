import { FormDemo } from '@/components/demos/form-demo';
import { PageHeader } from '@/components/ui/page-header';

const title = 'Демо формы';
export const metadata = { title };

export default function FormPage() {
  return (
    <>
      <PageHeader
        title={title}
        description="Заполните пример, проверьте ошибки и посмотрите результат. Записи в каталог здесь нет."
        demo
      />
      <FormDemo />
    </>
  );
}
