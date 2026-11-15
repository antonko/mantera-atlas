# Исследование

## Тема и исходник

Decision: развить существующую src/theme, локальные Halvar, defaults Mantine:
40px контролы, 44px touch, карточки 24px, поля 8px, Phosphor 20px.
Rationale: соответствует DESIGN.md и исследованным theme.ts/styles.css,
Shell.module.css, Form.module.css и Icon.tsx e-coupon-next. Исходник изучен
отдельным исследовательским агентом по speckit-plan; изменений там нет.
Alternatives: копирование полного theme/SaveBar добавило бы ненужные компоненты,
auth и перехват черновиков. Используется только визуальный язык.

## Полотно

Decision: @xyflow/react с контролируемыми узлами, custom node и штатной
клавиатурой, запрет создания/удаления связей, сброс локального состояния.
Rationale: уже выбранный ТЗ движок даёт drag/zoom/pan/focus; самодельное SVG-полотно
дублировало бы его. ELK нужен при реальных рецептах, сейчас фиксированная раскладка.
Alternatives: HTML drag-and-drop не покрывает полотно и доступность.
Источник: [официальная документация React Flow](https://reactflow.dev/learn/advanced-use/accessibility),
[controlled state](https://reactflow.dev/api-reference/hooks/use-nodes-state).

## Форма и поиск

Decision: Mantine Form с локальными проверками только демо, Spotlight только
для переходов, Notifications в общем provider. Предметные формы позже используют
общий Zod/Server Actions по ТЗ. Никаких запросов записи в демонстрации.
Rationale: использовать штатные компоненты текущего стека вместо второго решения.
Alternatives: отдельный form/search framework не нужен.
Источник: [Mantine Form](https://mantine.dev/form/use-form/),
[Spotlight](https://mantine.dev/x/spotlight/); документация проверена через Context7.

Все технические неопределённости разрешены. Версии новых пакетов фиксируются
при установке; ограничения демо явно показываются пользователю.
