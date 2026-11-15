# Данные UI-основы

Доменная модель и БД не меняются.

- NavigationItem: href, label, icon, description. Канонический список из 9
  разделов и UI-основы используется оболочкой, заглушками и Spotlight.
- DemoNode: id, position, data { label, kind, detail }; DemoEdge: id, source,
  target, label. 10 узлов локальной фикстуры. Изменение координат не меняет связи.
- DemoForm: name (trim, 2–100), slug (нижний латинский регистр, цифры, дефисы,
  2–64), kind (Service/Product/Deployment), environment (dev/stage/prod),
  description (до 1000), comment (до 200). Значения временные.
- Состояния формы: исходная → изменённая → ошибки либо диалог результата;
  сброс возвращает исходную. Состояния образцов: loading/empty/error/success.
- Единственная долговременная настройка — тема через Mantine.
