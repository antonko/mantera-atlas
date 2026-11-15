export const providerLabels = {
  'yandex-cloud': 'Yandex Cloud',
  selectel: 'Selectel',
  timeweb: 'Timeweb',
  other: 'Другая площадка',
};
export const lifecycleLabels = {
  planned: 'Планируется',
  active: 'В работе',
  deprecated: 'Устаревает',
};
export const criticalityLabels = {
  low: 'Низкая',
  medium: 'Средняя',
  high: 'Высокая',
  critical: 'Критическая',
};
export const actionLabels = {
  create: 'Создание',
  update: 'Изменение',
  archive: 'Архивирование',
  restore: 'Возврат из архива',
  revert: 'Откат версии',
};
export const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));
