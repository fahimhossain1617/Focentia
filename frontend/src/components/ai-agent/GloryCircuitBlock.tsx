'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { AlertCircle, Check, Code2, Copy, Eye, FileCode2 } from 'lucide-react';
import { copyRawText, extractMetaFilename } from './GloryCodeBlock';
import styles from './glory-rendering.module.css';

export interface SanitizedSvgResult {
  valid: boolean;
  svg: string;
  reason?: string;
}

const EVENT_ATTR_DOUBLE_RE = /\s+on[a-z]+\s*=\s*"[^"]*"/gi;
const EVENT_ATTR_SINGLE_RE = /\s+on[a-z]+\s*=\s*'[^']*'/gi;
const EVENT_ATTR_UNQUOTED_RE = /\s+on[a-z]+\s*=\s*[^\s"'=<>`]+/gi;
const JAVASCRIPT_URI_RE = /javascript\s*:/gi;
const DATA_HTML_RE = /data\s*:\s*text\/html/gi;
const EXTERNAL_URL_FN_RE = /url\s*\(\s*['"]?(?:https?:|\/\/|data:)[^)]*\)/gi;

/**
 * Strictly sanitizes circuit / SVG markup before rendering.
 * Blocks scripts, event handlers, foreignObject, embeds, styles, and external links.
 */
export function sanitizeCircuitSvg(raw: string): SanitizedSvgResult {
  if (typeof raw !== 'string') {
    return { valid: false, svg: '', reason: 'empty' };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, svg: '', reason: 'empty' };
  }

  // Require an <svg root opening tag in source
  if (!/<svg\b/i.test(trimmed)) {
    return { valid: false, svg: '', reason: 'missing_svg_root' };
  }

  if (typeof window === 'undefined' || typeof DOMPurify?.sanitize !== 'function') {
    return { valid: false, svg: '', reason: 'ssr' };
  }

  let cleaned = DOMPurify.sanitize(trimmed, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed', 'style'],
    FORBID_ATTR: [
      'onload',
      'onerror',
      'onclick',
      'onmouseover',
      'onfocus',
      'onblur',
      'href',
      'xlink:href',
      'formaction',
    ],
  });

  // Defense-in-depth regex pass for event handlers, dangerous URIs, and external url() links
  cleaned = cleaned
    .replace(EVENT_ATTR_DOUBLE_RE, '')
    .replace(EVENT_ATTR_SINGLE_RE, '')
    .replace(EVENT_ATTR_UNQUOTED_RE, '')
    .replace(JAVASCRIPT_URI_RE, '')
    .replace(DATA_HTML_RE, '')
    .replace(EXTERNAL_URL_FN_RE, 'none')
    .trim();

  if (!cleaned || !/<svg\b[^>]*>[\s\S]*<\/svg>/i.test(cleaned)) {
    return { valid: false, svg: '', reason: 'invalid_sanitized_svg' };
  }

  // Double-check forbidden tags cannot survive sanitization
  if (/<\s*(?:script|foreignobject|iframe|object|embed|style)\b/i.test(cleaned)) {
    return { valid: false, svg: '', reason: 'forbidden_element' };
  }

  return { valid: true, svg: cleaned };
}

export interface GloryCircuitBlockProps {
  source: string;
  meta?: string;
  lang?: 'bn' | 'en';
  isStreaming?: boolean;
}

export function GloryCircuitBlock({
  source,
  meta,
  lang = 'en',
  isStreaming = false,
}: GloryCircuitBlockProps) {
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<'preview' | 'source'>('preview');
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const rawSource = typeof source === 'string' ? source.replace(/\n$/, '') : '';
  const filename = useMemo(() => extractMetaFilename(meta) || 'circuit.svg', [meta]);

  const sanitized = useMemo<SanitizedSvgResult>(() => {
    if (!mounted) return { valid: false, svg: '', reason: 'ssr' };
    return sanitizeCircuitSvg(rawSource);
  }, [mounted, rawSource]);

  const canPreview = sanitized.valid;
  const showingPreview = mode === 'preview' && canPreview;
  const showInvalidNotice = mounted && !isStreaming && !sanitized.valid;

  const handleCopy = useCallback(async () => {
    const ok = await copyRawText(rawSource);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => setCopied(false), 1900);
  }, [rawSource]);

  const toggleMode = useCallback(() => {
    setMode((prev) => (prev === 'preview' ? 'source' : 'preview'));
  }, []);

  const copyLabel = copied
    ? lang === 'bn'
      ? 'কপি হয়েছে'
      : 'Copied'
    : lang === 'bn'
      ? 'কপি'
      : 'Copy';

  const previewLabel = lang === 'bn' ? 'প্রিভিউ' : 'Preview';
  const sourceLabel = lang === 'bn' ? 'সোর্স' : 'Source';
  const invalidNoticeText =
    lang === 'bn'
      ? 'অবৈধ সার্কিট SVG — সোর্স দেখানো হচ্ছে'
      : 'Invalid circuit SVG — showing source';

  return (
    <div className={styles.codeFrame} data-glory-circuit-block="true">
      <div className={styles.codeHeader}>
        <div className={styles.codeFileMeta}>
          <FileCode2 size={14} className={styles.codeFileIcon} aria-hidden="true" />
          <span className={styles.codeFilename} title={filename}>
            {filename}
          </span>
          <span className={styles.codeLangBadge}>SVG</span>
        </div>

        <div className={styles.codeActions}>
          {canPreview && (
            <button
              type="button"
              onClick={toggleMode}
              className={`${styles.headerBtn} ${showingPreview ? styles.headerBtnActive : ''}`}
              aria-label={showingPreview ? sourceLabel : previewLabel}
              aria-pressed={showingPreview}
            >
              {showingPreview ? (
                <>
                  <Code2 size={13} aria-hidden="true" />
                  <span>{sourceLabel}</span>
                </>
              ) : (
                <>
                  <Eye size={13} aria-hidden="true" />
                  <span>{previewLabel}</span>
                </>
              )}
            </button>
          )}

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

      {showInvalidNotice && (
        <div className={styles.circuitNotice} role="status">
          <AlertCircle size={14} aria-hidden="true" className={styles.codeFileIcon} />
          <span>{invalidNoticeText}</span>
        </div>
      )}

      {showingPreview ? (
        <div
          className={styles.circuitViewport}
          role="img"
          aria-label={filename}
          dangerouslySetInnerHTML={{ __html: sanitized.svg }}
        />
      ) : (
        <div className={styles.codeScroll}>
          <pre className={styles.codePre}>
            <code>{rawSource}</code>
          </pre>
        </div>
      )}
    </div>
  );
}

export default GloryCircuitBlock;
