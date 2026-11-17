# Задачи: основа web-интерфейса

Источник: [spec.md](spec.md), [plan.md](plan.md). Новые автотесты не создаются.

## Phase 1: Setup

- [X] T001 Подключить Mantine form/notifications/spotlight, Phosphor, xyflow в package.json и pnpm-lock.yaml

## Phase 2: Foundation

- [X] T002 Расширить тему, defaults контролов и тему порталов в src/theme/index.ts, src/theme/styles.css, src/theme/provider.tsx (FR-003, FR-009)

## Phase 3: US1 — Оболочка и переходы

Проверка: все прямые URL, активный пункт, Back, mobile Drawer, поиск, обе темы.

- [X] T003 [US1] Создать справочник навигации и адаптивную оболочку с шапкой/низом/skip-link в src/components/shell/ (FR-001, FR-002)
- [X] T004 [US1] Подключить Spotlight и тему в оболочке, обновить src/theme/theme-toggle.tsx (FR-003, FR-004)
- [X] T005 [US1] Реализовать обзор и честные заглушки в src/app/page.tsx, src/app/[section]/page.tsx и общий src/components/ui/page-header.tsx (FR-001, FR-002)

## Phase 4: US2 — Схема

Проверка: перемещение 10 блоков, клавиатура, zoom/fit/reset, временный характер.

- [X] T006 [US2] Реализовать фикстуру, custom nodes и управление в src/components/demos/diagram-demo.tsx и src/app/ui/diagram/page.tsx (FR-005, FR-007)

## Phase 5: US3 — Форма и состояния

Проверка: пустая/неверная/верная форма, фокус, диалог, сброс, состояния и повтор.

- [X] T007 [P] [US3] Создать общие состояния и демонстрацию в src/components/ui/content-state.tsx, src/app/ui/page.tsx (FR-008)
- [X] T008 [P] [US3] Реализовать локальную форму, валидацию и диалог в src/components/demos/form-demo.tsx, src/app/ui/form/page.tsx (FR-006, FR-007)

## Phase 6: Проверки и документация

- [X] T009 Обновить DESIGN.md и docs/design/e-coupon-reference.md по фактической реализации (FR-009)
- [X] T010 Выполнить проверки кода и ручную матрицу браузера, сохранить отчёт в specs/002-web-foundation/verification.md (FR-001–009, SC-001–005)

### Уточнение навигации от 17.11.2026

- [X] T011 [US1] Привести меню к актуальному §8 ТЗ, сохранить рабочие URL,
  синхронизировать Drawer, крошки, Spotlight и заглушки; проверить обе темы,
  матрицу размеров, переходы и клавиатуру, записать результат в
  `docs/design/2026-11-17-navigation.md`.

## Dependencies

T001 → T002 → T003 → T004/T005 → T006/T007/T008 → T009 → T010.
US1 — минимальный полезный результат; после него независимы US2 и US3.
Внутри US1 shell и routes используют один справочник — последовательно.
Внутри US2 фикстура и custom node связаны — последовательно.
US3 T007 и T008 допускают параллельную работу в разных файлах.
Реализация в текущем чате последовательная; исследование выполнено отдельно.

## Implementation Strategy

Сначала зависимости/тема и оболочка, затем самостоятельные демо, документация
и браузерная приёмка. Завершённые отметки ставятся только по фактическому результату.
