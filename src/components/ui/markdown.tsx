import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import styles from './markdown.module.css';

export function MarkdownContent({
  children,
  allowLinksAndImages = true,
}: {
  children: string;
  allowLinksAndImages?: boolean;
}) {
  return (
    <div className={styles.markdown}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={allowLinksAndImages ? undefined : ['a', 'img']}
        unwrapDisallowed
        components={{
          table: ({ node: _node, ...props }) => (
            <section
              className={styles.tableScroll}
              aria-label="Таблица Markdown"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: область прокрутки доступна клавиатурой
              tabIndex={0}
            >
              <table {...props} />
            </section>
          ),
          pre: ({ node: _node, ...props }) => (
            <section
              className={styles.tableScroll}
              aria-label="Блок кода"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: область прокрутки доступна клавиатурой
              tabIndex={0}
            >
              <pre {...props} />
            </section>
          ),
        }}
      >
        {children}
      </Markdown>
    </div>
  );
}
