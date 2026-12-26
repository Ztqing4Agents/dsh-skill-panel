/**
 * The one place a markdown body is rendered: both detail views use it.
 *
 * The text is third-party or user content, so it goes through the host's own renderer
 * (`MarkdownText`, the one the conversation uses): the panel does not grow a second
 * markdown pipeline, and it does not hand-roll a sanitizer. A renderer that throws must
 * not take the panel with it, so the boundary below turns any failure into the raw text.
 */
import { useMemo } from 'react';
import type { ReactNode } from 'react';

import { MarkdownBoundary, MarkdownSurface } from '../host-shell/discover-shell.tsx';
import { identityTranslate } from './translate.ts';
import { cn } from '../styles.ts';
import type { Translate } from './types.ts';

export { MarkdownBoundary };

/**
 * The chrome the host renderer cannot invent.
 *
 * `labels` is required, not optional: every fenced code block reads `labels.code.copyLabel`
 * and footnote chrome reads `labels.footnotes`, so a missing object throws on the very first
 * fence and the boundary then shows the whole document as plain text - tables, lists and
 * fences alike. That is why this is passed on every call instead of defaulted in the host.
 * @param {Function} t - translate function bound to this plugin's namespace.
 * @returns {{code: object, footnotes: string}} the markdown labels object.
 */
function labelsOf(t: Translate) {
  return {
    code: {
      copyLabel: t('markdown.codeCopy'),
      copiedLabel: t('markdown.codeCopied'),
      toolbarLabels: {
        codeLabel: t('markdown.codePlain'),
        wrapLabel: t('markdown.codeWrap'),
        unwrapLabel: t('markdown.codeUnwrap'),
      },
    },
    footnotes: t('markdown.footnotes'),
  };
}

/**
 * The host renderer with its labels.
 *
 * A component of its own so the labels object can be memoized: the host discards its
 * streaming render cache when `labels` changes identity, so a fresh object per render would
 * re-parse every chunk. `useMemo` keyed on the translate function keeps one identity per
 * locale for the life of the mount.
 * @param {{text: string, fallback: import('react').ReactNode, t: Function}} props - the markdown, the fallback node and the translate function.
 * @returns {import('react').ReactElement} the rendered document.
 */
function MarkdownBody({ text, fallback, t }: { text: string; fallback: ReactNode; t?: Translate }) {
  const translate = typeof t === 'function' ? t : identityTranslate;
  const labels = useMemo(() => labelsOf(translate), [translate]);
  return <MarkdownSurface text={text} labels={labels} fallback={fallback} />;
}

/**
 * Render one markdown body, falling back to the same text as a plain paragraph.
 * @param {{text: string, fallbackClassName?: string, t: Function}} props - the markdown,
 *   the class the fallback paragraph carries (each caller keeps its own type scale), and
 *   the translate function the host renderer's labels come from.
 * @returns {import('react').ReactElement} the rendered body.
 */
export function MarkdownBlock({ text, fallbackClassName, t }: { text: string; fallbackClassName?: string | null; t?: Translate }) {
  return (
    // A new text mounts a new body: the key keeps a failure of one document from
    // leaking into the next one.
    <MarkdownBody
      key={text}
      text={text}
      fallback={<p className={cn(fallbackClassName)}>{text}</p>}
      t={t}
    />
  );
}
