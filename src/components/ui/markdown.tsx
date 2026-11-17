import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import styles from './markdown.module.css';

export function MarkdownContent({ children }: { children: string }) {
  return (
    <div className={styles.markdown}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          table: ({ node: _node, ...props }) => (
            <section
              className={styles.tableScroll}
              aria-label="Таблица в описании"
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
