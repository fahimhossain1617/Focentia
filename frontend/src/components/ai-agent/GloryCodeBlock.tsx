'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Prism from 'prismjs';
import DOMPurify from 'dompurify';
import { Check, Copy, FileCode2 } from 'lucide-react';
import styles from './glory-rendering.module.css';

// Load Prism grammars in dependency order so SSR, Next.js build, and runtime never throw.
import 'prismjs/components/prism-clike';
import 'prismjs/components/prism-c';
import 'prismjs/components/prism-cpp';
import 'prismjs/components/prism-java';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-markup';
import 'prismjs/components/prism-markup-templating';
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-tsx';
import 'prismjs/components/prism-css';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-kotlin';
import 'prismjs/components/prism-php';
import 'prismjs/components/prism-go';
import 'prismjs/components/prism-rust';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-markdown';

const LANG_CONFIG: Record<string, { filename: string; label: string; prism: string }> = {
  py: { filename: 'main.py', label: 'Python', prism: 'python' },
  python: { filename: 'main.py', label: 'Python', prism: 'python' },
  python3: { filename: 'main.py', label: 'Python', prism: 'python' },
  ts: { filename: 'index.ts', label: 'TypeScript', prism: 'typescript' },
  typescript: { filename: 'index.ts', label: 'TypeScript', prism: 'typescript' },
  tsx: { filename: 'App.tsx', label: 'TSX', prism: 'tsx' },
  js: { filename: 'main.js', label: 'JavaScript', prism: 'javascript' },
  mjs: { filename: 'main.js', label: 'JavaScript', prism: 'javascript' },
  cjs: { filename: 'main.js', label: 'JavaScript', prism: 'javascript' },
  javascript: { filename: 'main.js', label: 'JavaScript', prism: 'javascript' },
  jsx: { filename: 'App.jsx', label: 'JSX', prism: 'jsx' },
  c: { filename: 'main.c', label: 'C', prism: 'c' },
  h: { filename: 'main.h', label: 'C', prism: 'c' },
  cpp: { filename: 'main.cpp', label: 'C++', prism: 'cpp' },
  'c++': { filename: 'main.cpp', label: 'C++', prism: 'cpp' },
  cc: { filename: 'main.cpp', label: 'C++', prism: 'cpp' },
  cxx: { filename: 'main.cpp', label: 'C++', prism: 'cpp' },
  hpp: { filename: 'main.hpp', label: 'C++', prism: 'cpp' },
  java: { filename: 'Main.java', label: 'Java', prism: 'java' },
  html: { filename: 'index.html', label: 'HTML', prism: 'markup' },
  htm: { filename: 'index.html', label: 'HTML', prism: 'markup' },
  markup: { filename: 'index.html', label: 'HTML', prism: 'markup' },
  xml: { filename: 'index.html', label: 'XML', prism: 'markup' },
  svg: { filename: 'circuit.svg', label: 'SVG', prism: 'markup' },
  css: { filename: 'styles.css', label: 'CSS', prism: 'css' },
  scss: { filename: 'styles.scss', label: 'SCSS', prism: 'css' },
  sql: { filename: 'query.sql', label: 'SQL', prism: 'sql' },
  kt: { filename: 'Main.kt', label: 'Kotlin', prism: 'kotlin' },
  kts: { filename: 'Main.kt', label: 'Kotlin', prism: 'kotlin' },
  kotlin: { filename: 'Main.kt', label: 'Kotlin', prism: 'kotlin' },
  php: { filename: 'index.php', label: 'PHP', prism: 'php' },
  go: { filename: 'main.go', label: 'Go', prism: 'go' },
  golang: { filename: 'main.go', label: 'Go', prism: 'go' },
  rs: { filename: 'main.rs', label: 'Rust', prism: 'rust' },
  rust: { filename: 'main.rs', label: 'Rust', prism: 'rust' },
  sh: { filename: 'script.sh', label: 'Bash', prism: 'bash' },
  bash: { filename: 'script.sh', label: 'Bash', prism: 'bash' },
  shell: { filename: 'script.sh', label: 'Shell', prism: 'bash' },
  zsh: { filename: 'script.sh', label: 'Bash', prism: 'bash' },
  json: { filename: 'data.json', label: 'JSON', prism: 'json' },
  jsonc: { filename: 'data.json', label: 'JSON', prism: 'json' },
  md: { filename: 'notes.md', label: 'Markdown', prism: 'markdown' },
  markdown: { filename: 'notes.md', label: 'Markdown', prism: 'markdown' },
  txt: { filename: 'output.txt', label: 'Text', prism: 'none' },
  text: { filename: 'output.txt', label: 'Text', prism: 'none' },
  plaintext: { filename: 'output.txt', label: 'Text', prism: 'none' },
};

/**
 * Extracts a clean filename from a markdown fence meta string, e.g.
 * `greet.ts`, `filename="solve.py"`, `title=app.js`, or `src/utils/math.ts`.
 */
export function extractMetaFilename(meta?: string): string | undefined {
  if (!meta || typeof meta !== 'string') return undefined;
  const trimmed = meta.trim();
  if (!trimmed) return undefined;

  const kvMatch = trimmed.match(/(?:filename|file|title)\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i);
  const candidate = kvMatch
    ? kvMatch[1] || kvMatch[2] || kvMatch[3]
    : trimmed.split(/\s+/)[0];

  if (!candidate) return undefined;
  const cleaned = candidate.replace(/^['"`]|['"`]$/g, '').trim();
  if (!cleaned || cleaned.length > 80) return undefined;
  if (!/^[a-zA-Z0-9._\-/]+$/.test(cleaned)) return undefined;
  if (!cleaned.includes('.') && cleaned.toLowerCase() !== 'makefile' && cleaned.toLowerCase() !== 'dockerfile') {
    return undefined;
  }
  return cleaned;
}

export function inferFilenameAndLang(
  language?: string,
  meta?: string
): { filename: string; label: string; prismLang: string } {
  const key = (language || '').trim().toLowerCase();
  const cfg = LANG_CONFIG[key];
  const metaFile = extractMetaFilename(meta);

  if (cfg) {
    return {
      filename: metaFile || cfg.filename,
      label: cfg.label,
      prismLang: cfg.prism,
    };
  }

  return {
    filename: metaFile || 'output.txt',
    label: key ? key.toUpperCase().slice(0, 12) : 'TEXT',
    prismLang: 'none',
  };
}

/**
 * Copies exact raw text with indentation intact.
 * Uses navigator.clipboard.writeText with a safe textarea fallback.
 */
export async function copyRawText(text: string): Promise<boolean> {
  if (typeof text !== 'string') return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy (e.g. restricted WebView context)
    }
  }

  if (typeof document === 'undefined') return false;

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export interface GloryCodeBlockProps {
  code: string;
  language?: string;
  meta?: string;
  filenameOverride?: string;
  lang?: 'bn' | 'en';
}

export function GloryCodeBlock({
  code,
  language,
  meta,
  filenameOverride,
  lang = 'en',
}: GloryCodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  const rawCode = typeof code === 'string' ? code.replace(/\n$/, '') : '';
  const info = useMemo(() => inferFilenameAndLang(language, meta), [language, meta]);
  const displayFilename = filenameOverride || info.filename;

  const highlightedHtml = useMemo(() => {
    if (!rawCode || info.prismLang === 'none') return null;
    try {
      const grammar = Prism.languages?.[info.prismLang];
      if (!grammar) return null;
      const html = Prism.highlight(rawCode, grammar, info.prismLang);
      if (typeof window !== 'undefined' && typeof DOMPurify?.sanitize === 'function') {
        return DOMPurify.sanitize(html, {
          ALLOWED_TAGS: ['span'],
          ALLOWED_ATTR: ['class'],
        });
      }
      return html;
    } catch {
      return null;
    }
  }, [rawCode, info.prismLang]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = useCallback(async () => {
    const ok = await copyRawText(rawCode);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => setCopied(false), 1900);
  }, [rawCode]);

  const copyLabel = copied
    ? lang === 'bn'
      ? 'কপি হয়েছে'
      : 'Copied'
    : lang === 'bn'
      ? 'কপি'
      : 'Copy';

  return (
    <div className={styles.codeFrame} data-glory-code-block="true">
      <div className={styles.codeHeader}>
        <div className={styles.codeFileMeta}>
          <FileCode2 size={14} className={styles.codeFileIcon} aria-hidden="true" />
          <span className={styles.codeFilename} title={displayFilename}>
            {displayFilename}
          </span>
          <span className={styles.codeLangBadge}>{info.label}</span>
        </div>

        <div className={styles.codeActions}>
          <button
            type="button"
            onClick={handleCopy}
            className={`${styles.headerBtn} ${copied ? styles.headerBtnCopied : ''}`}
            aria-label={copyLabel}
            title={copyLabel}
          >
            {copied ? (
              <Check size={13} aria-hidden="true" />
            ) : (
              <Copy size={13} aria-hidden="true" />
            )}
            <span>{copyLabel}</span>
          </button>
        </div>
      </div>

      <div className={styles.codeScroll}>
        <pre className={styles.codePre}>
          {highlightedHtml !== null ? (
            <code
              className={`language-${info.prismLang}`}
              dangerouslySetInnerHTML={{ __html: highlightedHtml }}
            />
          ) : (
            <code>{rawCode}</code>
          )}
        </pre>
      </div>
    </div>
  );
}

export default GloryCodeBlock;
