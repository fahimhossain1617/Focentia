"use client";

import DOMPurify from "dompurify";
import katex from "katex";
import { PDFDocument, rgb } from "pdf-lib";
import Prism from "prismjs";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-c";
import "prismjs/components/prism-cpp";
import "prismjs/components/prism-css";
import "prismjs/components/prism-java";
import "prismjs/components/prism-javascript";
import "prismjs/components/prism-json";
import "prismjs/components/prism-python";
import "prismjs/components/prism-typescript";

import { studyPagesService } from "@/features/study-pages/studyPagesService";
import { isNativePlatform, resolveApiUrl } from "@/lib/backendUrl";
import { resolveOwnerId } from "@/lib/guestId";
import { FocentiaNative } from "@/plugins/focentia-native";
import { localDb } from "@/services/localDbService";
import { noteService } from "@/services/noteService";
import type { Note, NoteAttachment, NoteBlock } from "@/types";
import type { PdfDestination, PdfJob } from "@/types/glory";

// ─── A4 Dimensions ───────────────────────────────────────────────────────────
const A4_PORTRAIT_PX = { width: 794, height: 1123 };
const A4_LANDSCAPE_PX = { width: 1123, height: 794 };
const A4_PORTRAIT_PT = { width: 595.28, height: 841.89 };
const A4_LANDSCAPE_PT = { width: 841.89, height: 595.28 };
const PAGE_MARGIN_PX = 44;
const FOOTER_HEIGHT_PX = 34;
const HEADER_HEIGHT_PX = 30;
const RENDER_SCALE = 1.6;
const JPEG_QUALITY = 0.86;
const THUMB_MAX_WIDTH = 320;
const FONT_CACHE_PATH = "/fonts/NotoSansBengali-Variable.woff2";

// ─── Module Caches (static assets only — NEVER user content) ─────────────────
let cachedBengaliFontDataUrl: string | null = null;
let bengaliFontLoadPromise: Promise<string | null> | null = null;
let cachedKatexCss: string | null = null;

// ─── Public Interfaces ───────────────────────────────────────────────────────
export interface PdfOutlineSection {
  heading: string;
  markdown: string;
  hasWideContent?: boolean;
}

export interface PdfOutlineResult {
  title: string;
  subtitle: string;
  orientation: "portrait" | "landscape";
  sections: PdfOutlineSection[];
  fallbackUsed?: boolean;
}

export interface GenerateGloryPdfOptions {
  jobId: string;
  title: string;
  topic: string;
  sourceContent?: string;
  orientation?: "portrait" | "landscape";
  destination: PdfDestination;
  userId?: string | null;
  lang?: "bn" | "en";
  authToken?: string;
  guestId?: string;
  addNote?: (note: Note) => Promise<void> | void;
  onProgress: (job: PdfJob) => void;
  signal?: AbortSignal;
}

interface PreparedPageSpec {
  pageIndex: number;
  isCover: boolean;
  orientation: "portrait" | "landscape";
  innerHtml: string;
  plainTitle?: string;
  plainLines?: Array<{ text: string; kind: "heading" | "body" | "code" | "meta" }>;
}

// ─── Small Pure Helpers ──────────────────────────────────────────────────────
export function createInitialPdfJob(params: {
  id?: string;
  title: string;
  topic: string;
  orientation?: "portrait" | "landscape";
  destination?: PdfDestination;
}): PdfJob {
  const id =
    params.id ||
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `pdf_${crypto.randomUUID()}`
      : `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);

  return {
    id,
    title: params.title.trim() || "Study Document",
    topic: params.topic.trim(),
    orientation: params.orientation === "landscape" ? "landscape" : "portrait",
    destination: params.destination,
    stage: params.destination ? "queued" : "awaiting_destination",
    progressPercent: 0,
    completedSections: 0,
    totalSections: 0,
    renderedPages: 0,
    totalPages: 0,
  };
}

function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Failed to encode file data."));
    };
    reader.onerror = () => reject(new Error("Failed to read file data."));
    reader.readAsDataURL(blob);
  });
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function ensureNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("PDF generation cancelled.", "AbortError");
  }
}

function sanitizeFileName(title: string): string {
  const dateStr = new Date().toISOString().slice(0, 10);
  const slug = (title || "Glory_Study_PDF")
    .trim()
    .replace(/[\\/:*?"<>|\r\n]+/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 56);
  return `${slug || "Glory_Study_PDF"}_${dateStr}.pdf`;
}

function toBnDigits(input: string | number): string {
  const map = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
  return String(input).replace(/\d/g, (d) => map[Number(d)] ?? d);
}

// ─── Font & KaTeX CSS Loaders ────────────────────────────────────────────────
async function loadBengaliFontDataUrl(): Promise<string | null> {
  if (cachedBengaliFontDataUrl) return cachedBengaliFontDataUrl;
  if (bengaliFontLoadPromise) return bengaliFontLoadPromise;

  bengaliFontLoadPromise = (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(FONT_CACHE_PATH, {
          cache: "force-cache",
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Font fetch HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        if (buf.byteLength < 10_000) throw new Error("Font file too small");
        const base64 = uint8ToBase64(new Uint8Array(buf));
        cachedBengaliFontDataUrl = `data:font/woff2;base64,${base64}`;
        return cachedBengaliFontDataUrl;
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      try {
        await document.fonts?.ready;
      } catch {
        // ignore
      }
      return null;
    } finally {
      bengaliFontLoadPromise = null;
    }
  })();

  return bengaliFontLoadPromise;
}

/**
 * Extracts already-loaded local KaTeX CSS rules from document.styleSheets so
 * math stacks cleanly inside SVG <foreignObject> with ZERO external CDN wait.
 * Strips non-data `url(...)` references from `@font-face` so the SVG never
 * taints the canvas or stalls on unreachable font paths.
 */
function extractSafeKatexCss(): string {
  if (cachedKatexCss !== null) return cachedKatexCss;
  if (typeof document === "undefined") return "";
  try {
    const rulesOut: string[] = [];
    for (let i = 0; i < document.styleSheets.length; i++) {
      const sheet = document.styleSheets[i];
      let cssRules: CSSRuleList | null = null;
      try {
        cssRules = sheet.cssRules;
      } catch {
        continue;
      }
      if (!cssRules) continue;
      for (let j = 0; j < cssRules.length; j++) {
        const text = cssRules[j].cssText;
        if (!text) continue;
        if (text.includes("@font-face")) {
          // Only keep data-URI font-face rules to prevent canvas tainting in foreignObject
          if (text.includes("data:font/")) {
            rulesOut.push(text);
          }
          continue;
        }
        if (text.includes(".katex")) {
          // Remove any stray non-data url(...) references inside CSS properties
          const sanitized = text.replace(/url\(\s*['"]?(?!data:)[^)'"]+['"]?\s*\)/gi, "none");
          rulesOut.push(sanitized);
        }
      }
    }
    cachedKatexCss = rulesOut.join("\n");
    return cachedKatexCss;
  } catch {
    return "";
  }
}

// ─── Outline Fetch & Local Fallback ──────────────────────────────────────────
function detectWideMarkdown(markdown: string): boolean {
  if (!markdown) return false;
  const lines = markdown.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      const cells = trimmed.slice(1, -1).split("|");
      if (cells.length >= 5) return true;
      if (trimmed.length >= 110 && cells.length >= 3) return true;
    }
  }
  const viewBox = markdown.match(/viewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)/i);
  if (viewBox && Number.parseFloat(viewBox[1]) > 640) return true;
  return false;
}

function buildLocalFallbackOutline(params: {
  title: string;
  topic: string;
  sourceContent?: string;
  orientation?: "portrait" | "landscape";
  lang: "bn" | "en";
}): PdfOutlineResult {
  const isEn = params.lang === "en";
  const cleanTitle = (params.title || params.topic || (isEn ? "Study Notes" : "স্টাডি নোটস")).trim();
  const cleanSubtitle = (params.topic || (isEn ? "Created by Glory AI" : "গ্লোরি এআই দিয়ে তৈরি")).trim();
  const source = (params.sourceContent || "").replace(/\r\n/g, "\n").trim();

  const sections: PdfOutlineSection[] = [];
  if (source) {
    const lines = source.split("\n");
    let heading = "";
    let buf: string[] = [];
    let inFence = false;
    const flush = () => {
      const body = buf.join("\n").trim();
      if (!body && !heading) return;
      sections.push({
        heading: heading || (isEn ? "Overview" : "সারসংক্ষেপ"),
        markdown: body,
        hasWideContent: detectWideMarkdown(body),
      });
      buf = [];
    };
    for (const line of lines) {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        buf.push(line);
        continue;
      }
      if (!inFence) {
        const m = line.match(/^#{1,3}\s+(.+?)\s*#*$/);
        if (m) {
          if (buf.some((l) => l.trim()) || heading) flush();
          heading = m[1].replace(/\*\*/g, "").trim();
          continue;
        }
      }
      buf.push(line);
    }
    flush();
  }

  if (sections.length === 0) {
    sections.push({
      heading: isEn ? "Overview" : "মূল বিষয়বস্তু",
      markdown: source || cleanSubtitle,
      hasWideContent: false,
    });
  }

  const orientation: "portrait" | "landscape" =
    params.orientation === "landscape" || sections.some((s) => s.hasWideContent)
      ? "landscape"
      : "portrait";

  return {
    title: cleanTitle,
    subtitle: cleanSubtitle,
    orientation,
    sections,
    fallbackUsed: true,
  };
}

async function fetchPdfOutline(opts: GenerateGloryPdfOptions): Promise<PdfOutlineResult> {
  const lang: "bn" | "en" = opts.lang === "en" ? "en" : "bn";
  const fallback = buildLocalFallbackOutline({
    title: opts.title,
    topic: opts.topic,
    sourceContent: opts.sourceContent,
    orientation: opts.orientation,
    lang,
  });

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-app-lang": lang,
    };
    if (opts.authToken) headers.Authorization = `Bearer ${opts.authToken}`;
    if (opts.guestId) headers["x-guest-id"] = opts.guestId;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35_000);
    const onParentAbort = () => controller.abort();
    opts.signal?.addEventListener("abort", onParentAbort, { once: true });

    try {
      const res = await fetch(resolveApiUrl("/api/glory/pdf-outline"), {
        method: "POST",
        headers,
        body: JSON.stringify({
          title: opts.title,
          topic: opts.topic,
          sourceContent: opts.sourceContent,
          orientation: opts.orientation,
          lang,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        if (opts.sourceContent?.trim()) return fallback;
        throw new Error(
          lang === "en"
            ? `Could not build outline (HTTP ${res.status}).`
            : `আউটলাইন তৈরি করা যায়নি (HTTP ${res.status})।`
        );
      }

      const data = (await res.json()) as Partial<PdfOutlineResult>;
      if (!Array.isArray(data.sections) || data.sections.length === 0) {
        return fallback;
      }

      const sections = data.sections
        .map((s) => ({
          heading: typeof s?.heading === "string" && s.heading.trim() ? s.heading.trim() : fallback.title,
          markdown: typeof s?.markdown === "string" ? s.markdown : "",
          hasWideContent: Boolean(s?.hasWideContent) || detectWideMarkdown(s?.markdown || ""),
        }))
        .filter((s) => s.heading || s.markdown);

      if (sections.length === 0) return fallback;

      const orientation: "portrait" | "landscape" =
        opts.orientation === "landscape" ||
        data.orientation === "landscape" ||
        sections.some((s) => s.hasWideContent)
          ? "landscape"
          : "portrait";

      return {
        title: typeof data.title === "string" && data.title.trim() ? data.title.trim() : fallback.title,
        subtitle:
          typeof data.subtitle === "string" && data.subtitle.trim()
            ? data.subtitle.trim()
            : fallback.subtitle,
        orientation,
        sections,
        fallbackUsed: Boolean(data.fallbackUsed),
      };
    } finally {
      clearTimeout(timeout);
      opts.signal?.removeEventListener("abort", onParentAbort);
    }
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    if (opts.sourceContent?.trim()) return fallback;
    throw new Error(
      lang === "en"
        ? "Could not reach Glory AI to build the PDF outline. Please retry."
        : "PDF আউটলাইন তৈরি করতে গ্লোরি এআই-এর সাথে সংযোগ হয়নি। আবার চেষ্টা করো।"
    );
  }
}

// ─── Safe Markdown -> XHTML Fragment Renderer ────────────────────────────────
function sanitizeSvgMarkup(rawSvg: string): string {
  const clean = DOMPurify.sanitize(rawSvg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["script", "foreignObject", "iframe", "object", "embed", "a", "image"],
    FORBID_ATTR: [
      "onload",
      "onerror",
      "onclick",
      "onmouseover",
      "onfocus",
      "onanimationstart",
      "href",
      "xlink:href",
    ],
    ADD_ATTR: ["viewBox", "preserveAspectRatio", "xmlns"],
  });
  return clean.trim();
}

function renderLatex(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      output: "html",
    });
  } catch {
    return `<span class="pdf-math-fallback">${escapeHtml(latex)}</span>`;
  }
}

function highlightCodeBlock(code: string, langRaw: string): string {
  const aliasMap: Record<string, string> = {
    js: "javascript",
    jsx: "javascript",
    ts: "typescript",
    tsx: "typescript",
    py: "python",
    sh: "bash",
    shell: "bash",
    "c++": "cpp",
    html: "markup",
    xml: "markup",
  };
  const key = (langRaw || "").toLowerCase().trim();
  const resolved = aliasMap[key] || key;
  const grammar = Prism.languages[resolved];
  const highlighted = grammar ? Prism.highlight(code, grammar, resolved) : escapeHtml(code);
  const badge = resolved ? `<div class="pdf-code-lang">${escapeHtml(resolved.toUpperCase())}</div>` : "";
  return `<div class="pdf-code-wrap">${badge}<pre class="pdf-code"><code>${highlighted}</code></pre></div>`;
}

function renderInlineMarkdown(input: string): string {
  if (!input) return "";
  // Split around inline code, inline math ($...$, \(...\)), so we never corrupt formulas or code
  const tokens = input.split(/(`[^`\n]+`|\\\([^)]+\\\)|\$(?!\s)[^$\n]+?(?<!\s)\$)/g);
  return tokens
    .map((part, idx) => {
      if (idx % 2 === 1) {
        if (part.startsWith("`") && part.endsWith("`")) {
          return `<code class="pdf-inline-code">${escapeHtml(part.slice(1, -1))}</code>`;
        }
        if (part.startsWith("\\(") && part.endsWith("\\)")) {
          return `<span class="pdf-inline-math">${renderLatex(part.slice(2, -2), false)}</span>`;
        }
        if (part.startsWith("$") && part.endsWith("$")) {
          return `<span class="pdf-inline-math">${renderLatex(part.slice(1, -1), false)}</span>`;
        }
      }
      let safe = escapeHtml(part);
      safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      safe = safe.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
      safe = safe.replace(/__([^_]+)__/g, "<strong>$1</strong>");
      return safe;
    })
    .join("");
}

function parseTableBlock(tableLines: string[]): { html: string; isWide: boolean } {
  const rows = tableLines
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|"))
    .map((l) =>
      l
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim())
    );

  if (rows.length === 0) return { html: "", isWide: false };

  // Detect separator row (| --- | :---: |)
  const isSep = (cells: string[]) => cells.every((c) => /^:?-{2,}:?$/.test(c.replace(/\s+/g, "")));
  let headerRow: string[] | null = null;
  let bodyRows = rows;
  if (rows.length >= 2 && isSep(rows[1])) {
    headerRow = rows[0];
    bodyRows = rows.slice(2);
  }

  const colCount = Math.max(
    headerRow?.length || 0,
    ...bodyRows.map((r) => r.length),
    0
  );
  const approxLineLen = tableLines.reduce((max, l) => Math.max(max, l.length), 0);
  const isWide = colCount >= 5 || (colCount >= 3 && approxLineLen >= 105);

  const thead = headerRow
    ? `<thead><tr>${headerRow.map((h) => `<th>${renderInlineMarkdown(h)}</th>`).join("")}</tr></thead>`
    : "";
  const tbody = `<tbody>${bodyRows
    .map(
      (r) =>
        `<tr>${Array.from({ length: colCount }, (_, i) => `<td>${renderInlineMarkdown(r[i] ?? "")}</td>`).join(
          ""
        )}</tr>`
    )
    .join("")}</tbody>`;

  return {
    html: `<div class="pdf-table-wrap"><table class="pdf-table">${thead}${tbody}</table></div>`,
    isWide,
  };
}

interface RenderedBlock {
  html: string;
  isWide: boolean;
  isHeading?: boolean;
  plainKind: "heading" | "body" | "code" | "meta";
  plainText: string;
}

function markdownToBlocks(markdown: string): RenderedBlock[] {
  const blocks: RenderedBlock[] = [];
  const lines = (markdown || "").replace(/\r\n/g, "\n").split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block or fenced SVG diagram
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_+-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1].toLowerCase();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const raw = buf.join("\n");
      if (lang === "svg" && raw.includes("<svg")) {
        const cleanSvg = sanitizeSvgMarkup(raw);
        if (cleanSvg) {
          const vb = cleanSvg.match(/viewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)/i);
          const isWide = Boolean(vb && Number.parseFloat(vb[1]) > 640);
          blocks.push({
            html: `<div class="pdf-diagram-wrap">${cleanSvg}</div>`,
            isWide,
            plainKind: "meta",
            plainText: "[Diagram]",
          });
          continue;
        }
      }
      blocks.push({
        html: highlightCodeBlock(raw, lang),
        isWide: buf.some((l) => l.length > 90),
        plainKind: "code",
        plainText: raw,
      });
      continue;
    }

    // Inline raw SVG block
    if (/^<svg\b/i.test(trimmed)) {
      const buf: string[] = [line];
      i++;
      while (i < lines.length && !/<\/svg>/i.test(buf[buf.length - 1])) {
        buf.push(lines[i]);
        i++;
      }
      const rawSvg = buf.join("\n");
      const cleanSvg = sanitizeSvgMarkup(rawSvg);
      if (cleanSvg) {
        const vb = cleanSvg.match(/viewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)/i);
        const isWide = Boolean(vb && Number.parseFloat(vb[1]) > 640);
        blocks.push({
          html: `<div class="pdf-diagram-wrap">${cleanSvg}</div>`,
          isWide,
          plainKind: "meta",
          plainText: "[Diagram]",
        });
      }
      continue;
    }

    // Display math block $$...$$ or \[...\]
    if (trimmed.startsWith("$$") || trimmed.startsWith("\\[")) {
      const isBracket = trimmed.startsWith("\\[");
      const closer = isBracket ? "\\]" : "$$";
      if (trimmed.endsWith(closer) && trimmed.length > 4) {
        const latex = trimmed.slice(2, -2);
        blocks.push({
          html: `<div class="pdf-math-block">${renderLatex(latex, true)}</div>`,
          isWide: false,
          plainKind: "body",
          plainText: latex.trim(),
        });
        i++;
        continue;
      }
      const buf: string[] = [trimmed.slice(2)];
      i++;
      while (i < lines.length) {
        const cur = lines[i];
        const closeIdx = cur.indexOf(closer);
        if (closeIdx >= 0) {
          buf.push(cur.slice(0, closeIdx));
          i++;
          break;
        }
        buf.push(cur);
        i++;
      }
      const latex = buf.join("\n").trim();
      blocks.push({
        html: `<div class="pdf-math-block">${renderLatex(latex, true)}</div>`,
        isWide: false,
        plainKind: "body",
        plainText: latex,
      });
      continue;
    }

    // Horizontal divider
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({
        html: `<hr class="pdf-hr" />`,
        isWide: false,
        plainKind: "meta",
        plainText: "",
      });
      i++;
      continue;
    }

    // Sub-headings
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (hMatch) {
      const level = Math.min(4, Math.max(2, hMatch[1].length + 1));
      const text = hMatch[2].trim();
      blocks.push({
        html: `<h${level} class="pdf-h${level}">${renderInlineMarkdown(text)}</h${level}>`,
        isWide: false,
        isHeading: true,
        plainKind: "heading",
        plainText: text.replace(/\*\*/g, ""),
      });
      i++;
      continue;
    }

    // Table
    if (trimmed.startsWith("|") && trimmed.includes("|", 1)) {
      const tLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tLines.push(lines[i]);
        i++;
      }
      const tbl = parseTableBlock(tLines);
      if (tbl.html) {
        blocks.push({
          html: tbl.html,
          isWide: tbl.isWide,
          plainKind: "body",
          plainText: tLines.join("\n"),
        });
      }
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      const qText = qLines.join(" ");
      blocks.push({
        html: `<blockquote class="pdf-quote">${renderInlineMarkdown(qText)}</blockquote>`,
        isWide: false,
        plainKind: "body",
        plainText: qText,
      });
      continue;
    }

    // Unordered or checklist
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      const plainItems: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const rawItem = lines[i].trim().replace(/^[-*+]\s+/, "");
        const checkMatch = rawItem.match(/^\[( |x|X)\]\s+(.*)$/);
        if (checkMatch) {
          const checked = checkMatch[1].toLowerCase() === "x";
          const box = checked ? "&#9745;" : "&#9744;";
          items.push(
            `<li class="pdf-check-item"><span class="pdf-check-box">${box}</span><span>${renderInlineMarkdown(
              checkMatch[2]
            )}</span></li>`
          );
          plainItems.push(`${checked ? "[x]" : "[ ]"} ${checkMatch[2]}`);
        } else {
          items.push(`<li>${renderInlineMarkdown(rawItem)}</li>`);
          plainItems.push(`• ${rawItem}`);
        }
        i++;
      }
      blocks.push({
        html: `<ul class="pdf-ul">${items.join("")}</ul>`,
        isWide: false,
        plainKind: "body",
        plainText: plainItems.join("\n"),
      });
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      const plainItems: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        const rawItem = lines[i].trim().replace(/^\d+[.)]\s+/, "");
        items.push(`<li>${renderInlineMarkdown(rawItem)}</li>`);
        plainItems.push(rawItem);
        i++;
      }
      blocks.push({
        html: `<ol class="pdf-ol">${items.join("")}</ol>`,
        isWide: false,
        plainKind: "body",
        plainText: plainItems.join("\n"),
      });
      continue;
    }

    // Paragraph (gather contiguous non-special lines)
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(\s*```|<svg\b|\$\$|\\\[|#{1,4}\s|\||>|[-*+]\s|\d+[.)]\s|-{3,}|\*{3,})/.test(lines[i].trim())
    ) {
      pLines.push(lines[i].trim());
      i++;
    }
    const pText = pLines.join(" ");
    if (pText) {
      blocks.push({
        html: `<p class="pdf-p">${renderInlineMarkdown(pText)}</p>`,
        isWide: false,
        plainKind: "body",
        plainText: pText,
      });
    }
  }

  return blocks;
}

// ─── Document Styles (Strict Focentia Navy-Blue Palette — NO teal/purple/green) ─
function buildPdfCss(bengaliFontDataUrl: string | null, katexCss: string): string {
  const fontFace = bengaliFontDataUrl
    ? `@font-face {
        font-family: "GloryNotoBengali";
        src: url("${bengaliFontDataUrl}") format("woff2");
        font-weight: 100 900;
        font-style: normal;
        font-display: block;
      }`
    : "";

  return `
    ${fontFace}
    ${katexCss}
    * { box-sizing: border-box; }
    .pdf-root {
      margin: 0;
      padding: 0;
      background: #FFFFFF;
      color: #0F1729;
      font-family: "GloryNotoBengali", "Noto Sans Bengali", "Segoe UI", Arial, sans-serif;
      font-size: 13.5px;
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
    }
    .pdf-page {
      position: relative;
      background: #FFFFFF;
      color: #0F1729;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .pdf-cover {
      padding: 0;
      justify-content: space-between;
    }
    .pdf-cover-bar {
      height: 14px;
      width: 100%;
      background: #223A5E;
    }
    .pdf-cover-subbar {
      height: 4px;
      width: 42%;
      background: #3A67B0;
    }
    .pdf-cover-body {
      padding: 56px 52px 32px 52px;
      flex: 1;
      display: flex;
      flex-direction: column;
    }
    .pdf-brand-row {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 44px;
    }
    .pdf-brand-mark {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      background: #223A5E;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .pdf-brand-text {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #3A67B0;
    }
    .pdf-cover-title {
      font-size: 32px;
      font-weight: 700;
      line-height: 1.32;
      color: #0F1729;
      margin: 0 0 14px 0;
      word-break: break-word;
    }
    .pdf-cover-subtitle {
      font-size: 16px;
      font-weight: 400;
      line-height: 1.55;
      color: #52627A;
      margin: 0 0 24px 0;
    }
    .pdf-cover-meta {
      display: flex;
      align-items: center;
      gap: 16px;
      font-size: 12.5px;
      color: #4A6C9B;
      padding: 10px 14px;
      background: #F3F6FB;
      border-left: 3px solid #223A5E;
      border-radius: 0 6px 6px 0;
      margin-bottom: 36px;
      width: fit-content;
    }
    .pdf-toc-card {
      margin-top: auto;
      padding: 22px 24px;
      background: #F7FAFE;
      border: 1px solid #DCE5F0;
      border-radius: 10px;
    }
    .pdf-toc-heading {
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #223A5E;
      margin: 0 0 12px 0;
    }
    .pdf-toc-list {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .pdf-toc-item {
      display: flex;
      align-items: baseline;
      gap: 10px;
      padding: 5px 0;
      border-bottom: 1px dashed #DCE5F0;
      font-size: 13px;
      color: #1E2A3F;
    }
    .pdf-toc-item:last-child {
      border-bottom: none;
    }
    .pdf-toc-num {
      font-weight: 700;
      color: #3A67B0;
      min-width: 22px;
      font-size: 12px;
    }
    .pdf-cover-footer {
      padding: 18px 52px 28px 52px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-top: 1px solid #DCE5F0;
      font-size: 11.5px;
      color: #52627A;
    }
    .pdf-content-page {
      padding: ${PAGE_MARGIN_PX}px ${PAGE_MARGIN_PX}px 28px ${PAGE_MARGIN_PX}px;
    }
    .pdf-page-header {
      height: ${HEADER_HEIGHT_PX}px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1.5px solid #223A5E;
      padding-bottom: 6px;
      margin-bottom: 16px;
      font-size: 11px;
      color: #4A6C9B;
      font-weight: 600;
      flex-shrink: 0;
    }
    .pdf-page-body {
      flex: 1;
      overflow: hidden;
    }
    .pdf-page-footer {
      height: ${FOOTER_HEIGHT_PX}px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-top: 1px solid #DCE5F0;
      padding-top: 8px;
      margin-top: 12px;
      font-size: 11px;
      color: #52627A;
      flex-shrink: 0;
    }
    .pdf-section-heading {
      font-size: 19px;
      font-weight: 700;
      color: #223A5E;
      line-height: 1.38;
      margin: 18px 0 10px 0;
      padding-bottom: 5px;
      border-bottom: 1px solid #DCE5F0;
    }
    .pdf-section-heading:first-child {
      margin-top: 0;
    }
    .pdf-h2, .pdf-h3 {
      font-size: 15.5px;
      font-weight: 700;
      color: #1E2A3F;
      line-height: 1.4;
      margin: 14px 0 6px 0;
    }
    .pdf-h4 {
      font-size: 14px;
      font-weight: 700;
      color: #3A67B0;
      line-height: 1.4;
      margin: 12px 0 5px 0;
    }
    .pdf-p {
      margin: 0 0 10px 0;
      font-size: 13.5px;
      line-height: 1.65;
      color: #111827;
      word-break: break-word;
    }
    .pdf-ul, .pdf-ol {
      margin: 4px 0 11px 0;
      padding-left: 22px;
    }
    .pdf-ul li, .pdf-ol li {
      margin: 0 0 4px 0;
      line-height: 1.58;
      font-size: 13.2px;
    }
    .pdf-check-item {
      list-style: none;
      margin-left: -18px;
      display: flex;
      gap: 7px;
      align-items: flex-start;
    }
    .pdf-check-box {
      color: #223A5E;
      font-weight: 700;
    }
    .pdf-quote {
      margin: 10px 0;
      padding: 10px 14px;
      background: #F3F6FB;
      border-left: 3.5px solid #3A67B0;
      border-radius: 0 6px 6px 0;
      color: #1E2A3F;
      font-size: 13px;
      line-height: 1.6;
    }
    .pdf-hr {
      border: none;
      border-top: 1px solid #DCE5F0;
      margin: 14px 0;
    }
    .pdf-inline-code {
      font-family: "Consolas", "SFMono-Regular", "Menlo", monospace;
      font-size: 11.8px;
      background: #E5EDF8;
      color: #1B2A44;
      padding: 1px 5px;
      border-radius: 4px;
    }
    .pdf-code-wrap {
      margin: 10px 0 12px 0;
      border: 1px solid #DCE5F0;
      border-radius: 8px;
      overflow: hidden;
      background: #F7FAFE;
    }
    .pdf-code-lang {
      background: #E5EDF8;
      color: #223A5E;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.06em;
      padding: 4px 10px;
      border-bottom: 1px solid #DCE5F0;
      font-family: "Consolas", "SFMono-Regular", monospace;
    }
    .pdf-code {
      margin: 0;
      padding: 10px 12px;
      font-family: "Consolas", "SFMono-Regular", "Menlo", monospace;
      font-size: 11.5px;
      line-height: 1.5;
      color: #0F1729;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .token.comment, .token.prolog, .token.doctype { color: #64748B; font-style: italic; }
    .token.keyword, .token.operator, .token.important { color: #223A5E; font-weight: 600; }
    .token.string, .token.attr-value, .token.char { color: #3A67B0; }
    .token.number, .token.boolean, .token.constant { color: #1E3A5F; font-weight: 600; }
    .token.function, .token.class-name { color: #0F294A; font-weight: 600; }
    .pdf-math-block {
      margin: 10px 0 12px 0;
      padding: 10px 12px;
      background: #F7FAFE;
      border: 1px solid #DCE5F0;
      border-radius: 8px;
      text-align: center;
      overflow: hidden;
      font-family: "Cambria Math", "Georgia", "Times New Roman", serif;
      color: #0F1729;
    }
    .pdf-inline-math {
      font-family: "Cambria Math", "Georgia", "Times New Roman", serif;
      color: #0F1729;
    }
    .pdf-math-fallback {
      font-family: "Consolas", monospace;
      font-size: 12px;
      color: #223A5E;
    }
    .pdf-table-wrap {
      margin: 10px 0 12px 0;
      overflow: hidden;
      border: 1px solid #DCE5F0;
      border-radius: 7px;
    }
    .pdf-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      line-height: 1.48;
    }
    .pdf-table th {
      background: #223A5E;
      color: #FFFFFF;
      font-weight: 600;
      text-align: left;
      padding: 7px 9px;
      border-right: 1px solid #335C9E;
    }
    .pdf-table th:last-child { border-right: none; }
    .pdf-table td {
      padding: 6px 9px;
      border-top: 1px solid #DCE5F0;
      border-right: 1px solid #E5EDF8;
      color: #111827;
      vertical-align: top;
      word-break: break-word;
    }
    .pdf-table td:last-child { border-right: none; }
    .pdf-table tbody tr:nth-child(even) td {
      background: #F7FAFE;
    }
    .pdf-diagram-wrap {
      margin: 12px 0;
      padding: 12px;
      border: 1px solid #DCE5F0;
      border-radius: 8px;
      background: #FFFFFF;
      display: flex;
      justify-content: center;
      align-items: center;
    }
    .pdf-diagram-wrap svg {
      max-width: 100%;
      height: auto;
    }
  `;
}

// ─── HTML Pagination (Measured Offscreen DOM) ────────────────────────────────
function buildCoverPageSpec(
  outline: PdfOutlineResult,
  lang: "bn" | "en",
  estimatedContentPages: number
): PreparedPageSpec {
  const isBn = lang === "bn";
  const dateStr = new Intl.DateTimeFormat(isBn ? "bn-BD" : "en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date());

  const totalPages = 1 + Math.max(1, estimatedContentPages);
  const tocItems = outline.sections
    .map((sec, idx) => {
      const num = isBn ? toBnDigits(String(idx + 1).padStart(2, "0")) : String(idx + 1).padStart(2, "0");
      return `<li class="pdf-toc-item"><span class="pdf-toc-num">${num}</span><span>${escapeHtml(
        sec.heading
      )}</span></li>`;
    })
    .join("");

  const dims = outline.orientation === "landscape" ? A4_LANDSCAPE_PX : A4_PORTRAIT_PX;
  const pageCountLabel = isBn
    ? `${toBnDigits(totalPages)} পৃষ্ঠা`
    : `${totalPages} ${totalPages === 1 ? "page" : "pages"}`;

  const innerHtml = `
    <div class="pdf-page pdf-cover" style="width:${dims.width}px;height:${dims.height}px;">
      <div>
        <div class="pdf-cover-bar"></div>
        <div class="pdf-cover-subbar"></div>
      </div>
      <div class="pdf-cover-body">
        <div class="pdf-brand-row">
          <div class="pdf-brand-mark">F</div>
          <div class="pdf-brand-text">FOCENTIA &#183; GLORY AI</div>
        </div>
        <h1 class="pdf-cover-title">${escapeHtml(outline.title)}</h1>
        ${outline.subtitle ? `<p class="pdf-cover-subtitle">${escapeHtml(outline.subtitle)}</p>` : ""}
        <div class="pdf-cover-meta">
          <span>${escapeHtml(dateStr)}</span>
          <span>&#183;</span>
          <span>${escapeHtml(pageCountLabel)}</span>
        </div>
        <div class="pdf-toc-card">
          <div class="pdf-toc-heading">${isBn ? "সূচিপত্র" : "Contents"}</div>
          <ol class="pdf-toc-list">${tocItems}</ol>
        </div>
      </div>
      <div class="pdf-cover-footer">
        <span>Focentia Study Document</span>
        <span>${escapeHtml(pageCountLabel)}</span>
      </div>
    </div>
  `;

  return {
    pageIndex: 0,
    isCover: true,
    orientation: outline.orientation,
    innerHtml,
    plainTitle: outline.title,
    plainLines: [
      { text: outline.subtitle || "", kind: "meta" },
      ...outline.sections.map((s, i) => ({ text: `${i + 1}. ${s.heading}`, kind: "body" as const })),
    ],
  };
}

async function paginateSectionsToPages(params: {
  outline: PdfOutlineResult;
  lang: "bn" | "en";
  css: string;
  onSectionDone: (completed: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<PreparedPageSpec[]> {
  const { outline, lang, css, onSectionDone, signal } = params;
  const isBn = lang === "bn";
  const totalSections = outline.sections.length;

  // Create isolated offscreen host purely for accurate height measurement
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-99999px";
  host.style.top = "0";
  host.style.visibility = "hidden";
  host.style.pointerEvents = "none";
  host.style.zIndex = "-1";
  const styleEl = document.createElement("style");
  styleEl.textContent = css;
  host.appendChild(styleEl);

  const rootWrap = document.createElement("div");
  rootWrap.className = "pdf-root";
  host.appendChild(rootWrap);
  document.body.appendChild(host);

  interface PageBucket {
    orientation: "portrait" | "landscape";
    htmlParts: string[];
    plainLines: Array<{ text: string; kind: "heading" | "body" | "code" | "meta" }>;
  }

  const buckets: PageBucket[] = [];

  try {
    const startBucket = (orientation: "portrait" | "landscape"): { bucket: PageBucket; measureEl: HTMLDivElement; maxH: number } => {
      const dims = orientation === "landscape" ? A4_LANDSCAPE_PX : A4_PORTRAIT_PX;
      const contentW = dims.width - PAGE_MARGIN_PX * 2;
      const maxH = dims.height - PAGE_MARGIN_PX - 28 - HEADER_HEIGHT_PX - 16 - FOOTER_HEIGHT_PX - 12;
      const bucket: PageBucket = { orientation, htmlParts: [], plainLines: [] };
      buckets.push(bucket);
      rootWrap.innerHTML = "";
      const measureEl = document.createElement("div");
      measureEl.style.width = `${contentW}px`;
      rootWrap.appendChild(measureEl);
      return { bucket, measureEl, maxH };
    };

    let current = startBucket(outline.orientation);

    for (let sIdx = 0; sIdx < totalSections; sIdx++) {
      ensureNotAborted(signal);
      const section = outline.sections[sIdx];
      const sectionOrientation: "portrait" | "landscape" =
        outline.orientation === "landscape" || section.hasWideContent ? "landscape" : "portrait";

      const renderedBlocks = markdownToBlocks(section.markdown);
      const secNeedsLandscape =
        sectionOrientation === "landscape" || renderedBlocks.some((b) => b.isWide);

      if (secNeedsLandscape && current.bucket.orientation !== "landscape") {
        if (current.bucket.htmlParts.length === 0) buckets.pop();
        current = startBucket("landscape");
      } else if (!secNeedsLandscape && outline.orientation === "portrait" && current.bucket.orientation === "landscape") {
        if (current.bucket.htmlParts.length === 0) buckets.pop();
        current = startBucket("portrait");
      }

      const headingBlock: RenderedBlock = {
        html: `<h2 class="pdf-section-heading">${escapeHtml(section.heading)}</h2>`,
        isWide: false,
        isHeading: true,
        plainKind: "heading",
        plainText: section.heading,
      };
      const allBlocks = [headingBlock, ...renderedBlocks];

      for (let bIdx = 0; bIdx < allBlocks.length; bIdx++) {
        const blk = allBlocks[bIdx];
        const wrapper = document.createElement("div");
        wrapper.innerHTML = blk.html;
        current.measureEl.appendChild(wrapper);

        const overflowed = current.measureEl.scrollHeight > current.maxH;
        const hasExisting = current.bucket.htmlParts.length > 0;

        if (overflowed && hasExisting) {
          current.measureEl.removeChild(wrapper);
          current = startBucket(secNeedsLandscape ? "landscape" : outline.orientation);
          const reWrap = document.createElement("div");
          reWrap.innerHTML = blk.html;
          current.measureEl.appendChild(reWrap);
        }

        // Keep heading together with at least the following block if heading alone barely fits at bottom
        if (blk.isHeading && bIdx + 1 < allBlocks.length && !overflowed) {
          const nextProbe = document.createElement("div");
          nextProbe.innerHTML = allBlocks[bIdx + 1].html;
          current.measureEl.appendChild(nextProbe);
          const headingOrphan = current.measureEl.scrollHeight > current.maxH && hasExisting;
          current.measureEl.removeChild(nextProbe);
          if (headingOrphan) {
            current.measureEl.removeChild(wrapper);
            current = startBucket(secNeedsLandscape ? "landscape" : outline.orientation);
            const reWrap = document.createElement("div");
            reWrap.innerHTML = blk.html;
            current.measureEl.appendChild(reWrap);
          }
        }

        current.bucket.htmlParts.push(blk.html);
        if (blk.plainText) {
          current.bucket.plainLines.push({ text: blk.plainText, kind: blk.plainKind });
        }
      }

      onSectionDone(sIdx + 1, totalSections);
      await yieldFrame();
    }
  } finally {
    document.body.removeChild(host);
  }

  const nonEmptyBuckets = buckets.filter((b) => b.htmlParts.length > 0);
  const totalPages = 1 + Math.max(1, nonEmptyBuckets.length);
  const coverSpec = buildCoverPageSpec(outline, lang, nonEmptyBuckets.length);

  const contentSpecs: PreparedPageSpec[] = nonEmptyBuckets.map((bucket, idx) => {
    const pageNum = idx + 2; // 1-indexed display (cover is page 1 / index 0)
    const dims = bucket.orientation === "landscape" ? A4_LANDSCAPE_PX : A4_PORTRAIT_PX;
    const footerRight = isBn
      ? `পৃষ্ঠা ${toBnDigits(pageNum)} / ${toBnDigits(totalPages)}`
      : `Page ${pageNum} of ${totalPages}`;
    const innerHtml = `
      <div class="pdf-page pdf-content-page" style="width:${dims.width}px;height:${dims.height}px;">
        <div class="pdf-page-header">
          <span>${escapeHtml(outline.title.slice(0, 72))}</span>
          <span>FOCENTIA</span>
        </div>
        <div class="pdf-page-body">
          ${bucket.htmlParts.join("\n")}
        </div>
        <div class="pdf-page-footer">
          <span>${escapeHtml((outline.subtitle || "").slice(0, 68))}</span>
          <span>${escapeHtml(footerRight)}</span>
        </div>
      </div>
    `;

    return {
      pageIndex: idx + 1,
      isCover: false,
      orientation: bucket.orientation,
      innerHtml,
      plainTitle: outline.title,
      plainLines: bucket.plainLines,
    };
  });

  return [coverSpec, ...contentSpecs];
}

// ─── Serialize HTML to strict XHTML for SVG <foreignObject> ──────────────────
function htmlToStrictXhtml(innerHtml: string): string {
  const container = document.createElement("div");
  container.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  container.className = "pdf-root";
  container.innerHTML = innerHtml;
  const serializer = new XMLSerializer();
  return serializer.serializeToString(container);
}

// ─── Canvas 2D HarfBuzz Fallback (uses browser text shaping, NEVER pdf-lib!) ─
async function rasterizePageViaCanvas2dFallback(
  spec: PreparedPageSpec
): Promise<{ blob: Blob; jpegBytes: Uint8Array; thumbDataUrl: string }> {
  try {
    await document.fonts?.ready;
  } catch {
    // ignore
  }
  const dims = spec.orientation === "landscape" ? A4_LANDSCAPE_PX : A4_PORTRAIT_PX;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(dims.width * RENDER_SCALE);
  canvas.height = Math.round(dims.height * RENDER_SCALE);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  ctx.scale(RENDER_SCALE, RENDER_SCALE);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, dims.width, dims.height);

  // Navy top bar
  ctx.fillStyle = "#223A5E";
  ctx.fillRect(0, 0, dims.width, spec.isCover ? 14 : 6);

  const fontStack = `"Noto Sans Bengali", "Segoe UI", Arial, sans-serif`;
  let y = spec.isCover ? 86 : 62;
  const maxW = dims.width - PAGE_MARGIN_PX * 2;

  const drawWrapped = (text: string, size: number, weight: string, color: string, lh: number) => {
    ctx.font = `${weight} ${size}px ${fontStack}`;
    ctx.fillStyle = color;
    const paragraphs = text.split("\n");
    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter(Boolean);
      let line = "";
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxW && line) {
          ctx.fillText(line, PAGE_MARGIN_PX, y);
          y += lh;
          line = word;
          if (y > dims.height - 52) return;
        } else {
          line = test;
        }
      }
      if (line && y <= dims.height - 52) {
        ctx.fillText(line, PAGE_MARGIN_PX, y);
        y += lh;
      }
    }
  };

  if (spec.isCover) {
    drawWrapped("FOCENTIA · GLORY AI", 12, "700", "#3A67B0", 28);
    y += 18;
    drawWrapped(spec.plainTitle || "", 30, "700", "#0F1729", 44);
    y += 14;
  } else {
    drawWrapped(spec.plainTitle || "", 12, "600", "#4A6C9B", 24);
    ctx.strokeStyle = "#DCE5F0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAGE_MARGIN_PX, y - 6);
    ctx.lineTo(dims.width - PAGE_MARGIN_PX, y - 6);
    ctx.stroke();
    y += 16;
  }

  for (const item of spec.plainLines || []) {
    if (y > dims.height - 52) break;
    if (item.kind === "heading") {
      y += 8;
      drawWrapped(item.text, 18, "700", "#223A5E", 28);
      y += 4;
    } else if (item.kind === "code") {
      drawWrapped(item.text, 11.5, "400", "#1E2A3F", 18);
      y += 6;
    } else if (item.kind === "meta") {
      drawWrapped(item.text, 13, "400", "#52627A", 22);
      y += 4;
    } else {
      drawWrapped(item.text, 13.5, "400", "#111827", 23);
      y += 6;
    }
  }

  return canvasToOutputs(canvas);
}

async function canvasToOutputs(
  canvas: HTMLCanvasElement
): Promise<{ blob: Blob; jpegBytes: Uint8Array; thumbDataUrl: string }> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (res) => {
        if (res && res.size > 500) resolve(res);
        else reject(new Error("Rendered page image was empty."));
      },
      "image/jpeg",
      JPEG_QUALITY
    );
  });

  const jpegBytes = new Uint8Array(await blob.arrayBuffer());

  // Build crisp small preview thumbnail
  const thumbScale = Math.min(1, THUMB_MAX_WIDTH / canvas.width);
  const tw = Math.max(1, Math.round(canvas.width * thumbScale));
  const th = Math.max(1, Math.round(canvas.height * thumbScale));
  const thumbCanvas = document.createElement("canvas");
  thumbCanvas.width = tw;
  thumbCanvas.height = th;
  const tctx = thumbCanvas.getContext("2d");
  if (!tctx) {
    return { blob, jpegBytes, thumbDataUrl: "" };
  }
  tctx.fillStyle = "#FFFFFF";
  tctx.fillRect(0, 0, tw, th);
  tctx.drawImage(canvas, 0, 0, tw, th);
  const thumbDataUrl = thumbCanvas.toDataURL("image/jpeg", 0.72);

  return { blob, jpegBytes, thumbDataUrl };
}

/**
 * Rasterizes one A4 XHTML page via SVG <foreignObject> with embedded base64
 * Noto Sans Bengali WOFF2 font for full HarfBuzz conjunct shaping.
 * Falls back cleanly to Canvas 2D HarfBuzz rendering if foreignObject is blocked
 * by a restricted WebView.
 */
async function rasterizePage(
  spec: PreparedPageSpec,
  css: string
): Promise<{ blob: Blob; jpegBytes: Uint8Array; thumbDataUrl: string }> {
  const dims = spec.orientation === "landscape" ? A4_LANDSCAPE_PX : A4_PORTRAIT_PX;

  try {
    const xhtml = htmlToStrictXhtml(spec.innerHtml);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.width}" height="${dims.height}" viewBox="0 0 ${dims.width} ${dims.height}">
      <defs>
        <style type="text/css"><![CDATA[${css}]]></style>
      </defs>
      <foreignObject x="0" y="0" width="${dims.width}" height="${dims.height}">
        ${xhtml}
      </foreignObject>
    </svg>`;

    const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timeout = setTimeout(() => reject(new Error("SVG rasterize timeout")), 10_000);
      el.onload = () => {
        clearTimeout(timeout);
        resolve(el);
      };
      el.onerror = () => {
        clearTimeout(timeout);
        reject(new Error("SVG foreignObject image decode failed"));
      };
      el.src = svgDataUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(dims.width * RENDER_SCALE);
    canvas.height = Math.round(dims.height * RENDER_SCALE);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    return await canvasToOutputs(canvas);
  } catch (err) {
    console.warn("[gloryPdfGenerator] foreignObject fallback triggered:", err);
    return rasterizePageViaCanvas2dFallback(spec);
  }
}

// ─── PDF Assembly (pdf-lib JPEG embedding only — NO plain text writer!) ──────
async function assemblePdfBlob(
  title: string,
  specs: PreparedPageSpec[],
  pageJpegs: Uint8Array[]
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(title || "Focentia PDF");
  pdfDoc.setCreator("Focentia Glory AI");

  for (let i = 0; i < pageJpegs.length; i++) {
    const embedded = await pdfDoc.embedJpg(pageJpegs[i]);
    const isLandscape = specs[i]?.orientation === "landscape";
    const pt = isLandscape ? A4_LANDSCAPE_PT : A4_PORTRAIT_PT;
    const page = pdfDoc.addPage([pt.width, pt.height]);
    page.drawRectangle({
      x: 0,
      y: 0,
      width: pt.width,
      height: pt.height,
      color: rgb(1, 1, 1),
    });
    const scale = Math.min(pt.width / embedded.width, pt.height / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;
    page.drawImage(embedded, {
      x: (pt.width - drawW) / 2,
      y: (pt.height - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  const copy = new Uint8Array(pdfBytes.byteLength);
  copy.set(pdfBytes);
  return new Blob([copy.buffer], { type: "application/pdf" });
}

export interface GenerateGloryPdfArtifactOptions {
  jobId: string;
  title: string;
  topic: string;
  sourceContent?: string;
  orientation?: "portrait" | "landscape";
  userId?: string | null;
  lang?: "bn" | "en";
  authToken?: string;
  guestId?: string;
  onProgress: (job: PdfJob) => void;
  signal?: AbortSignal;
}

interface GeneratedPdfArtifact {
  pdfBlob: Blob;
  pageBlobs: Blob[];
  outlineTitle: string;
  outlineSubtitle: string;
  sectionHeadings: string[];
  totalPages: number;
  fileName: string;
}

// In-memory store for freshly generated PDFs so Download / Save never re-renders
const generatedPdfArtifacts = new Map<string, GeneratedPdfArtifact>();

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(5, commaIdx);
    const semiIdx = header.indexOf(";");
    const mime = semiIdx > 0 ? header.slice(0, semiIdx) : "application/pdf";
    const binary = atob(dataUrl.slice(commaIdx + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Generates a PDF artifact in memory with real milestone progress (0% -> 100%)
 * without forcing the user to pick a save destination upfront.
 */
export async function generateGloryPdfArtifact(
  opts: GenerateGloryPdfArtifactOptions
): Promise<PdfJob> {
  const lang: "bn" | "en" = opts.lang === "en" ? "en" : "bn";

  let job: PdfJob = {
    id: opts.jobId,
    title: opts.title.trim() || (lang === "bn" ? "স্টাডি নোটস" : "Study Notes"),
    topic: opts.topic.trim(),
    orientation: opts.orientation === "landscape" ? "landscape" : "portrait",
    stage: "queued",
    progressPercent: 0,
    completedSections: 0,
    totalSections: 0,
    renderedPages: 0,
    totalPages: 0,
  };

  const emit = (patch: Partial<PdfJob>) => {
    job = { ...job, ...patch };
    opts.onProgress(job);
  };

  try {
    emit({ stage: "queued", progressPercent: 0, error: undefined });
    ensureNotAborted(opts.signal);

    // 1. Outline & Font Preparation (0% -> 15%)
    const [outline, bengaliFontDataUrl] = await Promise.all([
      fetchPdfOutline({
        ...opts,
        destination: "notes",
      }),
      loadBengaliFontDataUrl(),
    ]);
    ensureNotAborted(opts.signal);

    const katexCss = extractSafeKatexCss();
    const css = buildPdfCss(bengaliFontDataUrl, katexCss);
    const totalSections = outline.sections.length;

    emit({
      title: outline.title,
      topic: outline.subtitle,
      orientation: outline.orientation,
      stage: "outlining",
      progressPercent: 15,
      totalSections,
      completedSections: 0,
    });

    await yieldFrame();

    // 2. Process sections & paginate into A4 pages (15% -> 55%)
    const pageSpecs = await paginateSectionsToPages({
      outline,
      lang,
      css,
      signal: opts.signal,
      onSectionDone: (completed, total) => {
        const pct = 15 + Math.round(40 * (completed / Math.max(1, total)));
        emit({
          stage: "writing_sections",
          completedSections: completed,
          totalSections: total,
          progressPercent: pct,
        });
      },
    });

    ensureNotAborted(opts.signal);
    const totalPages = pageSpecs.length;
    if (totalPages === 0) {
      throw new Error(lang === "bn" ? "কোনো পৃষ্ঠা তৈরি করা যায়নি।" : "No pages were generated.");
    }

    // 3. Rasterize each A4 page via browser shaping (55% -> 92%)
    const pageBlobs: Blob[] = [];
    const pageJpegs: Uint8Array[] = [];
    let previewDataUrl: string | undefined;

    emit({
      stage: "rendering_pages",
      renderedPages: 0,
      totalPages,
      progressPercent: 55,
    });

    for (let i = 0; i < totalPages; i++) {
      ensureNotAborted(opts.signal);
      const rendered = await rasterizePage(pageSpecs[i], css);
      pageBlobs.push(rendered.blob);
      pageJpegs.push(rendered.jpegBytes);
      if (!previewDataUrl && rendered.thumbDataUrl) {
        previewDataUrl = rendered.thumbDataUrl;
      }

      const renderedPages = i + 1;
      const pct = 55 + Math.round(37 * (renderedPages / totalPages));
      emit({
        stage: "rendering_pages",
        renderedPages,
        totalPages,
        progressPercent: pct,
        ...(previewDataUrl ? { previewDataUrl } : {}),
      });
      await yieldFrame();
    }

    // 4. Assemble final PDF blob (92% -> 100%)
    ensureNotAborted(opts.signal);
    emit({ stage: "saving", progressPercent: 95 });
    const pdfBlob = await assemblePdfBlob(outline.title, pageSpecs, pageJpegs);
    const pdfDataUrl = await blobToDataUrl(pdfBlob);
    const fileName = sanitizeFileName(outline.title);

    generatedPdfArtifacts.set(job.id, {
      pdfBlob,
      pageBlobs,
      outlineTitle: outline.title,
      outlineSubtitle: outline.subtitle,
      sectionHeadings: outline.sections.map((s) => s.heading),
      totalPages,
      fileName,
    });

    emit({
      stage: "done",
      progressPercent: 100,
      previewDataUrl,
      pdfDataUrl,
      fileName,
      fileSize: pdfBlob.size,
      error: undefined,
    });
    return job;
  } catch (err) {
    const message =
      err instanceof DOMException && err.name === "AbortError"
        ? lang === "bn"
          ? "PDF তৈরি বাতিল করা হয়েছে।"
          : "PDF creation was cancelled."
        : err instanceof Error && err.message
        ? err.message
        : lang === "bn"
        ? "PDF তৈরি করা যায়নি। আবার চেষ্টা করো।"
        : "Could not create PDF. Please retry.";

    const frozenPct = job.progressPercent >= 100 ? 99 : job.progressPercent;
    emit({
      stage: "failed",
      progressPercent: frozenPct,
      error: message,
    });
    return job;
  }
}

/**
 * Saves an already-generated PDF artifact to either Notes & Files or the PDF section.
 */
export async function saveGloryPdfToDestination(
  job: PdfJob,
  destination: PdfDestination,
  opts: {
    userId?: string | null;
    lang?: "bn" | "en";
    addNote?: (note: Note) => Promise<void> | void;
  }
): Promise<{ savedRecordId: string | number; destination: PdfDestination }> {
  const lang: "bn" | "en" = opts.lang === "en" ? "en" : "bn";
  const ownerId = resolveOwnerId(opts.userId);
  const artifact = generatedPdfArtifacts.get(job.id);
  const pdfBlob = artifact?.pdfBlob ?? (job.pdfDataUrl ? dataUrlToBlob(job.pdfDataUrl) : null);

  if (!pdfBlob) {
    throw new Error(
      lang === "bn"
        ? "PDF ফাইলটি পাওয়া যায়নি। আবার তৈরি করো।"
        : "PDF file is not available. Please regenerate it."
    );
  }

  const title = artifact?.outlineTitle || job.title;
  const subtitle = artifact?.outlineSubtitle || job.topic || "";
  const sectionHeadings = artifact?.sectionHeadings || [];
  const totalPages = Math.max(1, artifact?.totalPages || job.totalPages || 1);
  const fileName = artifact?.fileName || job.fileName || sanitizeFileName(title);

  if (destination === "pdf_section") {
    const pageBlobs = artifact?.pageBlobs;
    if (!pageBlobs || pageBlobs.length === 0) {
      throw new Error(
        lang === "bn"
          ? "পৃষ্ঠাগুলোর ছবি পাওয়া যায়নি, তাই PDF সেকশনে সেভ করা যায়নি।"
          : "Rendered page images are no longer in memory for the PDF section."
      );
    }

    const createdNote = await studyPagesService.createNote("pdf_root", title, ownerId);
    const batchRes = await studyPagesService.addPagesBatch(
      {
        folderId: "pdf_root",
        noteId: createdNote.id,
        inputs: pageBlobs,
        source: "scan",
        displayMode: "original",
      },
      ownerId
    );
    if (batchRes.failedCount > 0 || batchRes.created.length < pageBlobs.length) {
      throw new Error(
        lang === "bn"
          ? "সবগুলো পৃষ্ঠা PDF সেকশনে সেভ করা যায়নি।"
          : "Not all pages could be saved to the PDF section."
      );
    }
    const verifiedPages = await studyPagesService.listPagesForNote(createdNote.id, ownerId);
    if (verifiedPages.length < pageBlobs.length) {
      throw new Error(
        lang === "bn"
          ? "সেভ হওয়া PDF পৃষ্ঠাগুলো যাচাই করা যায়নি।"
          : "Could not verify saved PDF pages."
      );
    }
    return { savedRecordId: createdNote.id, destination };
  }

  // destination === 'notes'
  const dataUrl = job.pdfDataUrl || (await blobToDataUrl(pdfBlob));
  const now = new Date().toISOString();
  const attId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `att_pdf_${crypto.randomUUID()}`
      : `att_pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  await localDb.put("attachments", {
    id: attId,
    userId: ownerId,
    fileName,
    fileSize: pdfBlob.size,
    fileType: "application/pdf",
    dataUrl,
    createdAt: now,
    updatedAt: now,
  });

  const noteId = Date.now() + Math.floor(Math.random() * 1000);
  const summaryText =
    lang === "bn"
      ? `${subtitle ? `${subtitle} — ` : ""}${toBnDigits(totalPages)} পৃষ্ঠার A4 PDF ডকুমেন্ট${
          sectionHeadings.length ? ` (${sectionHeadings.slice(0, 5).join(", ")})` : ""
        }`
      : `${subtitle ? `${subtitle} — ` : ""}${totalPages}-page A4 PDF document${
          sectionHeadings.length ? ` (${sectionHeadings.slice(0, 5).join(", ")})` : ""
        }`;

  const blocks: NoteBlock[] = [
    { id: `blk_${noteId}_h`, type: "h2", content: title },
    { id: `blk_${noteId}_p`, type: "paragraph", content: summaryText },
    {
      id: `blk_${noteId}_f`,
      type: "file",
      content: fileName,
      fileName,
      fileSize: pdfBlob.size,
      fileType: "application/pdf",
      url: dataUrl,
    },
  ];

  const attachment: NoteAttachment = {
    id: attId,
    name: fileName,
    size: pdfBlob.size,
    type: "application/pdf",
    url: dataUrl,
    uploadedAt: now,
  };

  const noteRecord: Note = {
    id: noteId,
    title,
    category: "PDF",
    blocks,
    attachments: [attachment],
    createdAt: now,
    updatedAt: now,
  };

  if (opts.addNote) {
    await opts.addNote(noteRecord);
  } else {
    const res = await noteService.saveNote(noteRecord, ownerId);
    if (!res.success) {
      throw new Error(res.error || "Failed to save note.");
    }
  }

  let verifiedNote = await localDb.get<Note>("notes", ownerId, noteRecord.id);
  if (!verifiedNote) {
    const saveRes = await noteService.saveNote(noteRecord, ownerId);
    if (!saveRes.success) {
      throw new Error(saveRes.error || "Failed to save note.");
    }
    verifiedNote = await localDb.get<Note>("notes", ownerId, noteRecord.id);
  }
  if (!verifiedNote) {
    throw new Error(
      lang === "bn"
        ? "নোটস ও ফাইলসে সেভ হওয়া ফাইলটি যাচাই করা যায়নি।"
        : "Could not verify saved PDF note."
    );
  }

  return { savedRecordId: noteRecord.id, destination };
}

/**
 * Downloads a generated PDF directly to the user's device.
 * - Android APK: uses existing native cache + ACTION_CREATE_DOCUMENT Save-As picker.
 * - Web: standard browser download (<a download>).
 */
export async function downloadGloryPdfToDevice(
  job: PdfJob
): Promise<{ saved: boolean; cancelled: boolean; error?: string }> {
  const artifact = generatedPdfArtifacts.get(job.id);
  const pdfBlob = artifact?.pdfBlob ?? (job.pdfDataUrl ? dataUrlToBlob(job.pdfDataUrl) : null);
  if (!pdfBlob) {
    return { saved: false, cancelled: false, error: "PDF file is not ready." };
  }

  const rawName = artifact?.fileName || job.fileName || sanitizeFileName(job.title);
  const safeName = rawName.toLowerCase().endsWith(".pdf") ? rawName : `${rawName}.pdf`;

  if (isNativePlatform()) {
    try {
      const base64 = await blobToBase64(pdfBlob);
      const cached = await FocentiaNative.writeStudyPdfCache({
        base64,
        fileName: safeName,
        pageCount: Math.max(1, job.totalPages || 1),
      });
      if (!cached?.filePath) {
        return { saved: false, cancelled: false, error: "Could not prepare PDF file." };
      }
      const res = await FocentiaNative.saveStudyPdfToUserLocation({
        filePath: cached.filePath,
        suggestedFileName: safeName,
      });
      return { saved: Boolean(res?.saved), cancelled: Boolean(res?.cancelled) };
    } catch (err: unknown) {
      return {
        saved: false,
        cancelled: false,
        error: String((err as { message?: string })?.message || "Failed to download PDF."),
      };
    }
  }

  try {
    const objectUrl = URL.createObjectURL(pdfBlob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = safeName;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {}
    }, 5000);
    return { saved: true, cancelled: false };
  } catch (err: unknown) {
    return {
      saved: false,
      cancelled: false,
      error: String((err as { message?: string })?.message || "Failed to download PDF."),
    };
  }
}

// ─── Main Orchestrator ───────────────────────────────────────────────────────
export async function generateAndSaveGloryPdf(opts: GenerateGloryPdfOptions): Promise<PdfJob> {
  const lang: "bn" | "en" = opts.lang === "en" ? "en" : "bn";
  const ownerId = resolveOwnerId(opts.userId);

  let job: PdfJob = {
    id: opts.jobId,
    title: opts.title.trim() || (lang === "bn" ? "স্টাডি নোটস" : "Study Notes"),
    topic: opts.topic.trim(),
    orientation: opts.orientation === "landscape" ? "landscape" : "portrait",
    destination: opts.destination,
    stage: "queued",
    progressPercent: 0,
    completedSections: 0,
    totalSections: 0,
    renderedPages: 0,
    totalPages: 0,
  };

  const emit = (patch: Partial<PdfJob>) => {
    job = { ...job, ...patch };
    opts.onProgress(job);
  };

  try {
    emit({ stage: "queued", progressPercent: 0, error: undefined });
    ensureNotAborted(opts.signal);

    // 1. Outline & Font Preparation (0% -> 15%)
    const [outline, bengaliFontDataUrl] = await Promise.all([
      fetchPdfOutline(opts),
      loadBengaliFontDataUrl(),
    ]);
    ensureNotAborted(opts.signal);

    const katexCss = extractSafeKatexCss();
    const css = buildPdfCss(bengaliFontDataUrl, katexCss);
    const totalSections = outline.sections.length;

    emit({
      title: outline.title,
      topic: outline.subtitle,
      orientation: outline.orientation,
      stage: "outlining",
      progressPercent: 15,
      totalSections,
      completedSections: 0,
    });

    await yieldFrame();

    // 2. Process sections & paginate into A4 pages (15% -> 55%)
    const pageSpecs = await paginateSectionsToPages({
      outline,
      lang,
      css,
      signal: opts.signal,
      onSectionDone: (completed, total) => {
        const pct = 15 + Math.round(40 * (completed / Math.max(1, total)));
        emit({
          stage: "writing_sections",
          completedSections: completed,
          totalSections: total,
          progressPercent: pct,
        });
      },
    });

    ensureNotAborted(opts.signal);
    const totalPages = pageSpecs.length;
    if (totalPages === 0) {
      throw new Error(lang === "bn" ? "কোনো পৃষ্ঠা তৈরি করা যায়নি।" : "No pages were generated.");
    }

    // 3. Rasterize each A4 page via browser shaping (55% -> 90%)
    const pageBlobs: Blob[] = [];
    const pageJpegs: Uint8Array[] = [];
    let previewDataUrl: string | undefined;

    emit({
      stage: "rendering_pages",
      renderedPages: 0,
      totalPages,
      progressPercent: 55,
    });

    for (let i = 0; i < totalPages; i++) {
      ensureNotAborted(opts.signal);
      const rendered = await rasterizePage(pageSpecs[i], css);
      pageBlobs.push(rendered.blob);
      pageJpegs.push(rendered.jpegBytes);
      if (!previewDataUrl && rendered.thumbDataUrl) {
        previewDataUrl = rendered.thumbDataUrl;
      }

      const renderedPages = i + 1;
      const pct = 55 + Math.round(35 * (renderedPages / totalPages));
      emit({
        stage: "rendering_pages",
        renderedPages,
        totalPages,
        progressPercent: pct,
        ...(previewDataUrl ? { previewDataUrl } : {}),
      });
      await yieldFrame();
    }

    // 4. Save strictly to the user-chosen destination (90% -> 99%)
    ensureNotAborted(opts.signal);
    emit({ stage: "saving", progressPercent: 92 });

    let savedRecordId: string | number;

    if (opts.destination === "pdf_section") {
      // Page 0 = cover page, Pages 1..N = separate single pages in 'pdf_root'
      const createdNote = await studyPagesService.createNote("pdf_root", outline.title, ownerId);
      emit({ stage: "saving", progressPercent: 95 });

      const batchRes = await studyPagesService.addPagesBatch(
        {
          folderId: "pdf_root",
          noteId: createdNote.id,
          inputs: pageBlobs,
          source: "scan",
          displayMode: "original",
        },
        ownerId
      );

      if (batchRes.failedCount > 0 || batchRes.created.length < pageBlobs.length) {
        throw new Error(
          lang === "bn"
            ? "সবগুলো পৃষ্ঠা PDF সেকশনে সেভ করা যায়নি।"
            : "Not all pages could be saved to the PDF section."
        );
      }

      emit({ stage: "saving", progressPercent: 98 });

      // Mandatory read-back verification before 100%
      const verifiedPages = await studyPagesService.listPagesForNote(createdNote.id, ownerId);
      if (verifiedPages.length < pageBlobs.length) {
        throw new Error(
          lang === "bn"
            ? "সেভ হওয়া PDF পৃষ্ঠাগুলো যাচাই করা যায়নি।"
            : "Could not verify saved PDF pages."
        );
      }

      savedRecordId = createdNote.id;
    } else {
      // destination === 'notes'
      const pdfBlob = await assemblePdfBlob(outline.title, pageSpecs, pageJpegs);
      emit({ stage: "saving", progressPercent: 95 });

      const dataUrl = await blobToDataUrl(pdfBlob);
      const now = new Date().toISOString();
      const fileName = sanitizeFileName(outline.title);
      const attId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? `att_pdf_${crypto.randomUUID()}`
          : `att_pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      await localDb.put("attachments", {
        id: attId,
        userId: ownerId,
        fileName,
        fileSize: pdfBlob.size,
        fileType: "application/pdf",
        dataUrl,
        createdAt: now,
        updatedAt: now,
      });

      const noteId = Date.now() + Math.floor(Math.random() * 1000);
      const summaryText =
        lang === "bn"
          ? `${outline.subtitle ? `${outline.subtitle} — ` : ""}${toBnDigits(totalPages)} পৃষ্ঠার A4 PDF ডকুমেন্ট (${outline.sections
              .map((s) => s.heading)
              .slice(0, 5)
              .join(", ")})`
          : `${outline.subtitle ? `${outline.subtitle} — ` : ""}${totalPages}-page A4 PDF document (${outline.sections
              .map((s) => s.heading)
              .slice(0, 5)
              .join(", ")})`;

      const blocks: NoteBlock[] = [
        {
          id: `blk_${noteId}_h`,
          type: "h2",
          content: outline.title,
        },
        {
          id: `blk_${noteId}_p`,
          type: "paragraph",
          content: summaryText,
        },
        {
          id: `blk_${noteId}_f`,
          type: "file",
          content: fileName,
          fileName,
          fileSize: pdfBlob.size,
          fileType: "application/pdf",
          url: dataUrl,
        },
      ];

      const attachment: NoteAttachment = {
        id: attId,
        name: fileName,
        size: pdfBlob.size,
        type: "application/pdf",
        url: dataUrl,
        uploadedAt: now,
      };

      const noteRecord: Note = {
        id: noteId,
        title: outline.title,
        category: "PDF",
        blocks,
        attachments: [attachment],
        createdAt: now,
        updatedAt: now,
      };

      if (opts.addNote) {
        await opts.addNote(noteRecord);
      } else {
        const res = await noteService.saveNote(noteRecord, ownerId);
        if (!res.success) {
          throw new Error(res.error || "Failed to save note.");
        }
      }

      emit({ stage: "saving", progressPercent: 98 });

      // Ensure persistence if callback updated state asynchronously, then verify read-back
      let verifiedNote = await localDb.get<Note>("notes", ownerId, noteRecord.id);
      if (!verifiedNote) {
        const saveRes = await noteService.saveNote(noteRecord, ownerId);
        if (!saveRes.success) {
          throw new Error(saveRes.error || "Failed to save note.");
        }
        verifiedNote = await localDb.get<Note>("notes", ownerId, noteRecord.id);
      }
      if (!verifiedNote) {
        throw new Error(
          lang === "bn"
            ? "নোটস ও ফাইলসে সেভ হওয়া ফাইলটি যাচাই করা যায়নি।"
            : "Could not verify saved PDF note."
        );
      }

      savedRecordId = noteRecord.id;
    }

    // 5. ONLY after verified write + read-back do we report 100% done!
    emit({
      stage: "done",
      progressPercent: 100,
      savedRecordId,
      error: undefined,
    });
    return job;
  } catch (err) {
    const message =
      err instanceof DOMException && err.name === "AbortError"
        ? lang === "bn"
          ? "PDF তৈরি বাতিল করা হয়েছে।"
          : "PDF creation was cancelled."
        : err instanceof Error && err.message
        ? err.message
        : lang === "bn"
        ? "PDF তৈরি করা যায়নি। আবার চেষ্টা করো।"
        : "Could not create PDF. Please retry.";

    // Freeze at exact real progressPercent (never 100%)
    const frozenPct = job.progressPercent >= 100 ? 99 : job.progressPercent;
    emit({
      stage: "failed",
      progressPercent: frozenPct,
      error: message,
    });
    return job;
  }
}
