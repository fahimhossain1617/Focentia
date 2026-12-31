'use client';

import React, { createContext, useContext, useMemo, useRef } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { prepareStreamingMarkdown, stripToolSyntaxFromText } from '@/lib/ai/formatCopyText';
import {
  computeWordEndOffsets,
  splitWordsPreserveWhitespace,
  useAdaptiveWordCursor,
  usePrefersReducedMotion,
} from '@/components/ai-agent/GloryWordReveal';
import GloryCodeBlock from '@/components/ai-agent/GloryCodeBlock';
import GloryCircuitBlock from '@/components/ai-agent/GloryCircuitBlock';
import GloryDiagramCard, {
  parseAndValidateDiagramSpec,
} from '@/components/ai-agent/GloryDiagramCard';
import styles from '@/components/ai-agent/glory-rendering.module.css';

export interface GloryMarkdownProps {
  content: string;
  isStreaming?: boolean;
  animateReveal?: boolean;
  plainOverlay?: boolean;
  lang?: 'bn' | 'en';
  onFollowUpClick?: (text: string) => void;
}

/**
 * Normalizes LaTeX \[ ... \] -> $$ ... $$ and \( ... \) -> $ ... $
 * strictly OUTSIDE fenced code blocks and inline code spans.
 */
function normalizeLatexDelimiters(markdown: string): string {
  if (!markdown || (!markdown.includes('\\[') && !markdown.includes('\\('))) {
    return markdown;
  }

  // Split by fenced code blocks (``` or ~~~) first
  const fenceRegex = /(```[\s\S]*?```|~~~[\s\S]*?~~~)/g;
  const parts = markdown.split(fenceRegex);

  return parts
    .map((part, idx) => {
      // Odd indices are fenced code blocks — leave completely untouched
      if (idx % 2 === 1) return part;

      // Split by inline code spans so `\(` or `\[` inside backticks stays raw
      const inlineCodeRegex = /(`[^`\n]*`)/g;
      return part
        .split(inlineCodeRegex)
        .map((seg, segIdx) => {
          if (segIdx % 2 === 1) return seg;
          let out = seg.replace(
            /\\\[([\s\S]*?)\\\]/g,
            (_, inner: string) => `\n$$\n${inner.trim()}\n$$\n`
          );
          out = out.replace(
            /\\\(([\s\S]*?)\\\)/g,
            (_, inner: string) => `$${inner.trim()}$`
          );
          return out;
        })
        .join('');
    })
    .join('');
}

interface HastPositionNode {
  position?: {
    start?: { offset?: number };
    end?: { offset?: number };
  };
  data?: {
    meta?: string | null;
  };
  tagName?: string;
}

function shouldSkipRevealElement(el: React.ReactElement): boolean {
  if (typeof el.type === 'string') {
    if (el.type === 'code' || el.type === 'pre' || el.type === 'svg' || el.type === 'math') {
      return true;
    }
  }
  const props = el.props as { className?: string } | undefined;
  if (typeof props?.className === 'string' && props.className.includes('katex')) {
    return true;
  }
  return false;
}

/**
 * Recursively wraps text nodes in whitespace-split word spans ONLY while reveal is active.
 * Never breaks Bangla conjuncts and never touches KaTeX/code elements.
 */
function applyWordRevealToChildren(
  children: React.ReactNode,
  startOffset: number,
  revealedCharOffset: number
): React.ReactNode {
  const tracker = { pos: startOffset };

  const walk = (node: React.ReactNode, keyPrefix: string): React.ReactNode => {
    if (typeof node === 'string') {
      const tokens = splitWordsPreserveWhitespace(node);
      return tokens.map((token, idx) => {
        if (!token) return null;
        const tokenStart = tracker.pos;
        tracker.pos += token.length;

        if (/^\s+$/.test(token)) {
          return <React.Fragment key={`${keyPrefix}-s-${idx}`}>{token}</React.Fragment>;
        }

        const isRevealed = tokenStart < revealedCharOffset;
        if (!isRevealed) {
          return (
            <span key={`${keyPrefix}-w-${idx}`} className={styles.wordTokenPending}>
              {token}
            </span>
          );
        }

        return (
          <span key={`${keyPrefix}-w-${idx}`} className={styles.wordTokenAnimated}>
            {token}
          </span>
        );
      });
    }

    if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
      if (shouldSkipRevealElement(node)) {
        return node;
      }
      if (node.props && node.props.children !== undefined) {
        return React.cloneElement(
          node,
          undefined,
          React.Children.map(node.props.children, (child, cIdx) =>
            walk(child, `${keyPrefix}-${cIdx}`)
          )
        );
      }
      return node;
    }

    if (Array.isArray(node)) {
      return node.map((child, idx) => walk(child, `${keyPrefix}-a-${idx}`));
    }

    return node;
  };

  return React.Children.map(children, (child, idx) => walk(child, `r-${idx}`));
}

interface GloryRevealContextValue {
  revealActive: boolean;
  revealedCharOffset: number;
  lang: 'bn' | 'en';
  isStreaming: boolean;
  plainOverlay: boolean;
  onFollowUpClick?: (text: string) => void;
}

const GloryRevealContext = createContext<GloryRevealContextValue>({
  revealActive: false,
  revealedCharOffset: Number.POSITIVE_INFINITY,
  lang: 'en',
  isStreaming: false,
  plainOverlay: false,
});

function createRevealBlock<
  T extends 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'li' | 'blockquote' | 'td' | 'th',
>(Tag: T) {
  const BlockComp = ({
    node,
    children,
    ...rest
  }: React.ComponentPropsWithoutRef<T> & { node?: HastPositionNode }) => {
    const { revealActive, revealedCharOffset } = useContext(GloryRevealContext);
    const startOffset = node?.position?.start?.offset ?? 0;
    const inner = revealActive
      ? applyWordRevealToChildren(children, startOffset, revealedCharOffset)
      : children;
    return React.createElement(Tag, rest, inner);
  };
  BlockComp.displayName = `GloryMd_${Tag}`;
  return BlockComp;
}

const GloryMdTable = ({ children }: React.ComponentPropsWithoutRef<'table'>) => (
  <div className={styles.tableScroll}>
    <table>{children}</table>
  </div>
);

const GloryMdPre = ({ children }: React.ComponentPropsWithoutRef<'pre'>) => <>{children}</>;

const GloryMdCode = ({
  node,
  className,
  children,
  ...props
}: React.ComponentPropsWithoutRef<'code'> & { node?: HastPositionNode }) => {
  const { lang, isStreaming, plainOverlay, onFollowUpClick } = useContext(GloryRevealContext);
  const match = /language-([^\s]+)/.exec(className || '');
  const rawCode = String(children ?? '');
  const meta = typeof node?.data?.meta === 'string' ? node.data.meta : undefined;
  const isFenced = Boolean(match) || rawCode.includes('\n');

  if (!isFenced) {
    return (
      <code className={styles.inlineCode} {...props}>
        {children}
      </code>
    );
  }

  const language = (match?.[1] || '').toLowerCase();

  // Validated React SVG Diagram Map (never trusts model-written SVG for maps)
  if (language === 'diagram' || language === 'glory-diagram') {
    if (plainOverlay) {
      return null;
    }
    const spec = parseAndValidateDiagramSpec(rawCode);
    if (spec) {
      return (
        <GloryDiagramCard
          spec={spec}
          lang={lang}
          onFollowUpClick={onFollowUpClick}
        />
      );
    }
    if (isStreaming) {
      return (
        <div
          data-testid="diagram-streaming-loader"
          className="my-2.5 flex items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-xs text-[var(--text-muted)]"
        >
          <span
            className="inline-block w-2 h-2 rounded-full animate-pulse"
            style={{ backgroundColor: 'var(--secondary, #4A6C9B)' }}
            aria-hidden="true"
          />
          <span>{lang === 'bn' ? 'ডায়াগ্রাম তৈরি হচ্ছে…' : 'Preparing diagram…'}</span>
        </div>
      );
    }
    return (
      <div
        data-testid="diagram-parse-fallback"
        className="my-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3 text-xs text-[var(--text-muted)]"
      >
        {lang === 'bn'
          ? 'ডায়াগ্রামটি এই মুহূর্তে দেখানো যায়নি।'
          : 'This diagram could not be displayed.'}
      </div>
    );
  }

  // Strictly sanitized Circuit / SVG preview block
  if (language === 'circuit' || language === 'svg') {
    return (
      <GloryCircuitBlock
        source={rawCode}
        meta={meta}
        lang={lang}
        isStreaming={isStreaming}
      />
    );
  }

  return (
    <GloryCodeBlock
      code={rawCode}
      language={language}
      meta={meta}
      lang={lang}
    />
  );
};

const GloryMdLink = ({
  href,
  children,
  ...rest
}: React.ComponentPropsWithoutRef<'a'>) => (
  <a href={href} target="_blank" rel="noopener noreferrer" {...rest}>
    {children}
  </a>
);

// Module-level stable component map so React NEVER remounts paragraphs, code blocks, or diagrams on reveal ticks
const STABLE_MARKDOWN_COMPONENTS: Components = {
  p: createRevealBlock('p'),
  h1: createRevealBlock('h1'),
  h2: createRevealBlock('h2'),
  h3: createRevealBlock('h3'),
  h4: createRevealBlock('h4'),
  li: createRevealBlock('li'),
  blockquote: createRevealBlock('blockquote'),
  td: createRevealBlock('td'),
  th: createRevealBlock('th'),
  table: GloryMdTable,
  pre: GloryMdPre,
  code: GloryMdCode,
  a: GloryMdLink,
};

export default function GloryMarkdown({
  content,
  isStreaming = false,
  animateReveal = false,
  plainOverlay = false,
  lang = 'en',
  onFollowUpClick,
}: GloryMarkdownProps) {
  const reducedMotion = usePrefersReducedMotion();
  const initialAnimateRef = useRef(animateReveal);

  const safeText = useMemo(() => {
    const raw = typeof content === 'string' ? content.normalize('NFC') : '';
    const sanitizeOpts = { stripValidDiagramCards: plainOverlay };
    const cleaned = isStreaming
      ? prepareStreamingMarkdown(raw, sanitizeOpts)
      : stripToolSyntaxFromText(raw, false, sanitizeOpts);
    return normalizeLatexDelimiters(cleaned);
  }, [content, isStreaming, plainOverlay]);

  const effectiveAnimate = initialAnimateRef.current && animateReveal && !isStreaming;

  const wordEndOffsets = useMemo(
    () => (effectiveAnimate ? computeWordEndOffsets(safeText) : []),
    [effectiveAnimate, safeText]
  );

  const { revealedCharOffset, isRevealing } = useAdaptiveWordCursor(wordEndOffsets, {
    enabled: effectiveAnimate,
    isStreaming,
  });

  const revealActive = effectiveAnimate && !reducedMotion && isRevealing;
  const showCaret = isStreaming || (effectiveAnimate && !reducedMotion && isRevealing);

  const contextValue = useMemo<GloryRevealContextValue>(
    () => ({
      revealActive,
      revealedCharOffset,
      lang,
      isStreaming,
      plainOverlay,
      onFollowUpClick,
    }),
    [revealActive, revealedCharOffset, lang, isStreaming, plainOverlay, onFollowUpClick]
  );

  return (
    <GloryRevealContext.Provider value={contextValue}>
      <div
        className={`glory-markdown ${styles.markdownRoot} text-sm leading-relaxed text-[var(--text)] [&_p]:my-1.5 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_h1]:text-base [&_h1]:font-semibold [&_h1]:mt-3 [&_h1]:mb-1.5 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h2]:mt-3 [&_h2]:mb-1 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mt-2.5 [&_h3]:mb-1 [&_h4]:text-sm [&_h4]:font-semibold [&_h4]:mt-2 [&_h4]:mb-0.5 [&_hr]:my-3 [&_hr]:border-[var(--border)] [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--secondary)] [&_blockquote]:pl-3 [&_blockquote]:text-[var(--text-muted)] [&_a]:text-[var(--secondary-ink)] [&_a]:underline [&_strong]:font-semibold`}
      >
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[rehypeKatex]}
          components={STABLE_MARKDOWN_COMPONENTS}
          skipHtml
        >
          {safeText}
        </ReactMarkdown>
        {showCaret && (
          <span aria-hidden="true" className={styles.revealCaret} />
        )}
      </div>
    </GloryRevealContext.Provider>
  );
}
