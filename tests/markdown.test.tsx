import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { MarkdownContent } from '@/components/ui/markdown';

const render = (children: string) =>
  renderToStaticMarkup(createElement(MarkdownContent, { children }));

test('descriptions render Markdown headings, nested lists, code, links and GFM tables', () => {
  const html = render(`# Заголовок

**Текст** и ~~старое~~, [ссылка](https://example.com).

- Первый
  - Вложенный

\`код\`

\`\`\`js
const value = 1;
\`\`\`

| Поле | Значение |
| --- | --- |
| CPU | 4 |
`);
  for (const fragment of [
    '<h1>Заголовок</h1>',
    '<strong>Текст</strong>',
    '<del>старое</del>',
    '<ul>',
    '<pre>',
    '<code',
    '<table>',
    '<th>Поле</th>',
    'href="https://example.com"',
  ])
    expect(html).toContain(fragment);
});

test('descriptions do not execute raw HTML or unsafe link and image URLs', () => {
  const html = render(
    '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[опасно](javascript:alert%281%29)\n\n![картинка](javascript:alert%281%29)',
  );
  expect(html).not.toContain('<script');
  expect(html).not.toContain('onerror');
  expect(html).not.toContain('javascript:');
});
