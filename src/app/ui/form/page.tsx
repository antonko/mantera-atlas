import { FormDemo } from '../../../components/demos/form-demo';
import { PageHeader } from '../../../components/ui/page-header';

export default function FormPage() {
  return (
    <>
      <PageHeader
        title="Демо формы"
        description="Заполните пример, проверьте ошибки и посмотрите результат. Записи в каталог здесь нет."
        demo
      />
      <FormDemo />
    </>
  );
}
