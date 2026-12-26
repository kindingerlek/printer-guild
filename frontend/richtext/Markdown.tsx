import { createElement, Fragment, useMemo, type ReactNode } from 'react';
import type { Token } from 'markdown-it';
import { markdown } from '../../lib/markdown';

const TAGS = new Set(['p', 'strong', 'em', 's', 'ul', 'ol', 'li', 'blockquote']);

// Elements made from what was read, never HTML, so nothing typed can run.
function elements(tokens: Token[]): ReactNode[] {
  const open: { token?: Token; children: ReactNode[] }[] = [{ children: [] }];
  tokens.forEach((token, key) => {
    const add = (node: ReactNode) => open[open.length - 1].children.push(node);
    if (token.nesting > 0) open.push({ token, children: [] });
    else if (token.nesting < 0) {
      const { token: start, children } = open.pop()!;
      const { tag, hidden } = start!;
      const heading = /^h([1-6])$/.exec(tag);
      if (tag === 'a')
        add(
          <a key={key} href={String(start!.attrGet('href'))} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        );
      // Below the titles of the page.
      else if (heading) add(createElement(`h${Math.min(6, Number(heading[1]) + 3)}`, { key }, ...children));
      else if (hidden || !TAGS.has(tag)) add(<Fragment key={key}>{children}</Fragment>);
      else
        add(
          createElement(
            tag as 'ol',
            tag === 'ol' ? { key, start: Number(start!.attrGet('start') ?? 1) } : { key },
            ...children
          )
        );
    } else if (token.type === 'inline') add(<Fragment key={key}>{elements(token.children || [])}</Fragment>);
    else if (token.type === 'softbreak' || token.type === 'hardbreak') add(<br key={key} />);
    else if (token.type === 'code_inline') add(<code key={key}>{token.content}</code>);
    else if (token.type === 'fence')
      add(
        <pre key={key}>
          <code>{token.content}</code>
        </pre>
      );
    else if (token.type === 'hr') add(<hr key={key} />);
    else add(token.content);
  });
  return open[0].children;
}

// Text written with RichText, formatted.
export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  const content = useMemo(() => elements(markdown.parse(text, {})), [text]);
  return <div className={`markdown ${className}`.trim()}>{content}</div>;
}
