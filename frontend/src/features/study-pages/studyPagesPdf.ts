import { PDFDocument, rgb } from "pdf-lib";
import { isNativePlatform } from "../../lib/backendUrl";
import { FocentiaNative } from "../../plugins/focentia-native";
import { renderPageDisplayToJpegDataUrl } from "./scanEnhancer";
import {
  A4_TEMPLATE_CSS,
  computeDeterministicA4Plan,
  renderStructuredA4InnerHtml,
} from "./a4PageLayout";
import { STRUCTURED_PAGE_CSS } from "./structuredPageRenderer";
import {
  legacyTextToTypedBlocks,
  renderTypedBlocksToHtmlFragment,
  TYPED_PAGE_DOCUMENT_CSS,
} from "./typedPageRenderer";
import type { PageAnnotation, StudyPageRecord } from "./types";

export type StudyPdfMode = "images" | "typed";

export interface GeneratedStudyPdf {
  mode: StudyPdfMode;
  suggestedFileName: string;
  pageCount: number;
  sizeBytes: number;
  /** Native Android cached file path & URIs (when on Capacitor Android) */
  filePath?: string;
  fileUri?: string;
  contentUri?: string;
  /** Web Blob & preview object URL (or HTML preview for web typed PDF) */
  blob?: Blob;
  objectUrl?: string;
  /** Rendered HTML string for typed-text preview / web print fallback */
  typedHtml?: string;
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const A4_MARGIN = 22;

// Lightweight in-memory PDF cache keyed by note content fingerprint (avoids regenerating unchanged PDFs)
let cachedPdfFingerprint: string | null = null;
let cachedPdfResult: GeneratedStudyPdf | null = null;
let cachedKatexCss: string | null = null;

function computePdfFingerprint(
  noteTitle: string,
  pages: StudyPageRecord[],
  mode: StudyPdfMode,
  lang: "en" | "bn"
): string {
  const pageSig = pages
    .map(
      (p) =>
        `${p.id}:${p.updatedAt}:${p.activeVersion || ""}:${p.displayMode || ""}:${p.rotation || 0}:${
          p.annotations?.length || 0
        }`
    )
    .join("|");
  return `${noteTitle}::${mode}::${lang}::${pageSig}`;
}

/**
 * Extracts already-loaded local KaTeX CSS rules from document.styleSheets so
 * typed PDF HTML renders offline and instantly without blocking on external CDN.
 */
function extractLocalKatexCss(): string {
  if (cachedKatexCss !== null) return cachedKatexCss;
  if (typeof document === "undefined") return "";
  try {
    const katexRules: string[] = [];
    const bengaliFontVar = getComputedStyle(document.body).getPropertyValue("--font-bengali").trim();
    if (bengaliFontVar) {
      katexRules.push(`:root { --font-bengali: ${bengaliFontVar}; }`);
    }
    for (let i = 0; i < document.styleSheets.length; i++) {
      const sheet = document.styleSheets[i];
      let rules: CSSRuleList | null = null;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      if (!rules) continue;
      for (let j = 0; j < rules.length; j++) {
        const text = rules[j].cssText;
        if (
          text.includes(".katex") ||
          text.includes("KaTeX") ||
          (text.includes("@font-face") && (text.includes("woff2") || text.includes("Noto") || text.includes("Bengali")))
        ) {
          katexRules.push(text);
        }
      }
    }
    cachedKatexCss = katexRules.join("\n");
    return cachedKatexCss;
  } catch {
    return "";
  }
}

async function getFastJpegBytesForPage(pageRecord: StudyPageRecord): Promise<Uint8Array> {
  const useScan = pageRecord.displayMode === "scan" && Boolean(pageRecord.scanBlob);
  const blob = useScan && pageRecord.scanBlob ? pageRecord.scanBlob : pageRecord.imageBlob;
  const hasAnnotations = Boolean(pageRecord.annotations && pageRecord.annotations.length > 0);
  const hasCrop = Boolean(pageRecord.cropRect);
  const rot = useScan ? (pageRecord.scanBlobRotation === pageRecord.rotation ? 0 : pageRecord.rotation) : pageRecord.rotation;

  // Fast path: directly embed untouched compressed JPEG blob (skips canvas decode/re-encode!)
  if (
    blob &&
    blob.type === "image/jpeg" &&
    blob.size > 0 &&
    blob.size <= 1_400_000 &&
    !hasAnnotations &&
    !hasCrop &&
    !rot
  ) {
    const ab = await blob.arrayBuffer();
    return new Uint8Array(ab);
  }

  const jpegDataUrl = await renderPageDisplayToJpegDataUrl(pageRecord, 1300, 0.78);
  return dataUrlToUint8Array(jpegDataUrl);
}

export function buildSuggestedPdfFileName(noteTitle: string, mode: StudyPdfMode): string {
  const dateStr = new Date().toISOString().slice(0, 10);
  const cleanTitle = (noteTitle || "Study_Note")
    .trim()
    .replace(/[\\/:*?"<>|\r\n]+/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 60);
  const suffix = mode === "typed" ? "_Typed" : "";
  return `${cleanTitle || "Study_Note"}${suffix}_${dateStr}.pdf`;
}

export function formatPdfBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] || "";
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderAnnotationsSvgOverlay(annotations?: PageAnnotation[]): string {
  if (!annotations || annotations.length === 0) return "";
  const els = annotations
    .map((ann) => {
      if (ann.tool === "text" && ann.text) {
        const x = ((ann.x ?? 0.1) * 794).toFixed(1);
        const y = ((ann.y ?? 0.1) * 1123).toFixed(1);
        return `<g opacity="${ann.opacity ?? 1}"><rect x="${x}" y="${y}" rx="6" ry="6" width="210" height="34" fill="#FFFBEB" stroke="${escapeHtml(
          ann.color || "#2563EB"
        )}" stroke-width="1.5"/><text x="${Number(x) + 8}" y="${
          Number(y) + 21
        }" font-size="13" font-weight="600" fill="${escapeHtml(
          ann.color || "#1E293B"
        )}">${escapeHtml(ann.text.slice(0, 60))}</text></g>`;
      }
      if (ann.points && ann.points.length >= 2) {
        const pts = ann.points
          .map((p) => `${(p.x * 794).toFixed(1)},${(p.y * 1123).toFixed(1)}`)
          .join(" ");
        const sw = Math.max(2, (ann.width || 0.004) * 794).toFixed(1);
        return `<polyline points="${pts}" fill="none" stroke="${escapeHtml(
          ann.color
        )}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${
          ann.opacity ?? 1
        }" />`;
      }
      return "";
    })
    .filter(Boolean)
    .join("");
  if (!els) return "";
  return `<svg class="ann-overlay" viewBox="0 0 794 1123" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">${els}</svg>`;
}

/**
 * Builds clean A4 HTML for Typed Text (or mixed Typed + Image) PDF export.
 * Uses Noto Sans Bengali + KaTeX CSS + Android/Web HarfBuzz shaping so Bangla
 * conjuncts (ক্ষ, ন্ত্র, স্ত্রী, কর্ম) and math render identically to the A4 reader.
 */
export function buildTypedTextHtml(
  noteTitle: string,
  pages: StudyPageRecord[],
  lang: "en" | "bn",
  imageDataUrlsByPageId?: Record<string, string>
): string {
  const sections: string[] = [];
  pages.forEach((page, index) => {
    const hasStructured = Boolean(
      page.structuredPage &&
        (page.structuredPage.blocks.length > 0 || page.structuredPage.title || page.structuredPage.subtitle)
    );
    const blocks =
      page.typedBlocks && page.typedBlocks.length > 0
        ? page.typedBlocks
        : page.typedText?.trim()
        ? legacyTextToTypedBlocks(page.typedText)
        : [];
    const useTyped =
      (hasStructured || blocks.length > 0) && (page.activeVersion || "typed") === "typed";
    const annOverlay = renderAnnotationsSvgOverlay(page.annotations);

    if (useTyped) {
      if (hasStructured && page.structuredPage) {
        const plan = computeDeterministicA4Plan(page.structuredPage);
        const pageLang = page.structuredPage.pageLanguage === "bn" || lang === "bn" ? "bn" : "en";
        const totalSub = plan.pages.length;
        plan.pages.forEach((slice, subIdx) => {
          const brk = sections.length > 0 ? " a4-break" : "";
          const inner = renderStructuredA4InnerHtml({
            page: page.structuredPage!,
            blocksSlice: slice.blocks,
            includeHeader: slice.includeHeader,
            twoColumnShortItems: plan.fit.twoColumnShortItems,
            questionStartIndex: slice.questionStartIndex,
          }).html;
          const footer = totalSub > 1 ? `<div class="a4-page-footer">${subIdx + 1} / ${totalSub}</div>` : "";
          sections.push(
            `<section class="a4-sheet${brk}" data-lang="${pageLang}" style="--a4-body-px:${plan.fit.bodyPx}px;--a4-lh:${plan.fit.lineHeight};--a4-gap-scale:${plan.fit.gapScale};">${inner}${footer}${annOverlay}</section>`
          );
        });
        return;
      }

      const brk = sections.length > 0 ? " a4-break" : "";
      const bodyHtml = renderTypedBlocksToHtmlFragment(blocks, lang);
      sections.push(
        `<section class="a4-sheet${brk}"><div class="tp-a4-content">${bodyHtml}</div>${annOverlay}</section>`
      );
      return;
    }

    const brk = sections.length > 0 ? " a4-break" : "";
    const imgSrc = imageDataUrlsByPageId?.[page.id];
    if (imgSrc) {
      sections.push(
        `<section class="a4-sheet a4-image-sheet${brk}"><img class="a4-page-img" src="${imgSrc}" alt="Page ${
          index + 1
        }" />${annOverlay}</section>`
      );
      return;
    }

    sections.push(
      `<section class="a4-sheet${brk}"><p class="empty">${
        lang === "bn" ? "(এই পৃষ্ঠায় কোনো কন্টেন্ট নেই)" : "(Empty page)"
      }</p></section>`
    );
  });
  const sectionsHtml = sections.join("");

  const inlineKatexCss = extractLocalKatexCss();

  return `<!DOCTYPE html>
<html lang="${lang === "bn" ? "bn" : "en"}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=794, initial-scale=1.0" />
<title>${escapeHtml(noteTitle)}</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111827;
    font-family: "Noto Sans Bengali", "Inter", "Segoe UI", Roboto, Arial, sans-serif;
  }
  .a4-image-sheet {
    padding: 24px !important;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .a4-page-img {
    max-width: 100%;
    max-height: 1075px;
    object-fit: contain;
    display: block;
  }
  .a4-break {
    page-break-before: always;
    break-before: page;
  }
  .ann-overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .empty {
    color: #94a3b8;
    font-style: italic;
  }
  ${inlineKatexCss}
  ${TYPED_PAGE_DOCUMENT_CSS}
  ${STRUCTURED_PAGE_CSS}
  ${A4_TEMPLATE_CSS}
</style>
</head>
<body>
  ${sectionsHtml}
</body>
</html>`;
}

/**
 * Generates an A4 PDF from selected/all study pages in order.
 * - Parallel page preparation + direct JPEG fast-path + in-memory cache for unchanged notes.
 * - Typed mode: self-contained inline KaTeX CSS (zero external CDN hang!) -> Android WebView PdfDocument.
 */
export async function generateStudyPdf(params: {
  noteTitle: string;
  pages: StudyPageRecord[];
  mode: StudyPdfMode;
  lang: "en" | "bn";
  onProgress?: (current: number, total: number) => void;
}): Promise<GeneratedStudyPdf> {
  const { noteTitle, pages, mode, lang, onProgress } = params;
  const suggestedFileName = buildSuggestedPdfFileName(noteTitle, mode);
  const fingerprint = computePdfFingerprint(noteTitle, pages, mode, lang);

  // Instant return from cache when note content hasn't changed
  if (cachedPdfFingerprint === fingerprint && cachedPdfResult) {
    onProgress?.(pages.length, Math.max(1, pages.length));
    return {
      ...cachedPdfResult,
      suggestedFileName,
      objectUrl: cachedPdfResult.blob ? URL.createObjectURL(cachedPdfResult.blob) : cachedPdfResult.objectUrl,
    };
  }

  if (mode === "typed") {
    const imageMap: Record<string, string> = {};
    let completed = 0;
    await Promise.all(
      pages.map(async (p) => {
        const hasTyped =
          Boolean(p.structuredPage && p.structuredPage.blocks.length > 0) ||
          (p.typedBlocks && p.typedBlocks.length > 0) ||
          Boolean(p.typedText?.trim());
        if (!hasTyped || p.activeVersion === "original") {
          imageMap[p.id] = await renderPageDisplayToJpegDataUrl(p, 1300, 0.78);
        }
        completed += 1;
        onProgress?.(completed, Math.max(1, pages.length));
      })
    );

    const html = buildTypedTextHtml(noteTitle, pages, lang, imageMap);
    if (isNativePlatform()) {
      const nativeRes = await FocentiaNative.renderHtmlToPdf({
        html,
        fileName: suggestedFileName,
      });
      onProgress?.(pages.length, Math.max(1, pages.length));
      const result: GeneratedStudyPdf = {
        mode: "typed",
        suggestedFileName,
        pageCount: nativeRes.pageCount || pages.length,
        sizeBytes: nativeRes.sizeBytes,
        filePath: nativeRes.filePath,
        fileUri: nativeRes.fileUri,
        contentUri: nativeRes.contentUri,
        typedHtml: html,
      };
      cachedPdfFingerprint = fingerprint;
      cachedPdfResult = result;
      return result;
    }

    const htmlBlob = new Blob([html], { type: "text/html;charset=utf-8" });
    onProgress?.(pages.length, Math.max(1, pages.length));
    const result: GeneratedStudyPdf = {
      mode: "typed",
      suggestedFileName,
      pageCount: pages.length,
      sizeBytes: htmlBlob.size,
      blob: htmlBlob,
      objectUrl: URL.createObjectURL(htmlBlob),
      typedHtml: html,
    };
    cachedPdfFingerprint = fingerprint;
    cachedPdfResult = result;
    return result;
  }

  // Image pages -> parallel JPEG preparation + fast-path direct embedding via pdf-lib
  let preparedCount = 0;
  const jpegBytesList = await Promise.all(
    pages.map(async (pageRecord) => {
      const bytes = await getFastJpegBytesForPage(pageRecord);
      preparedCount += 1;
      onProgress?.(preparedCount, Math.max(1, pages.length));
      return bytes;
    })
  );

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(noteTitle || "Study Pages");
  pdfDoc.setCreator("Focentia Study Pages");

  for (let i = 0; i < jpegBytesList.length; i++) {
    const embedded = await pdfDoc.embedJpg(jpegBytesList[i]);
    const page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    page.drawRectangle({
      x: 0,
      y: 0,
      width: A4_WIDTH,
      height: A4_HEIGHT,
      color: rgb(1, 1, 1),
    });

    const maxW = A4_WIDTH - A4_MARGIN * 2;
    const maxH = A4_HEIGHT - A4_MARGIN * 2;
    const scale = Math.min(maxW / embedded.width, maxH / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;
    const x = (A4_WIDTH - drawW) / 2;
    const y = (A4_HEIGHT - drawH) / 2;

    page.drawImage(embedded, { x, y, width: drawW, height: drawH });
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  const copyBytes = new Uint8Array(pdfBytes.byteLength);
  copyBytes.set(pdfBytes);
  const blob = new Blob([copyBytes.buffer], { type: "application/pdf" });
  const objectUrl = URL.createObjectURL(blob);

  if (isNativePlatform()) {
    const base64 = uint8ArrayToBase64(pdfBytes);
    const nativeRes = await FocentiaNative.writeStudyPdfCache({
      base64,
      fileName: suggestedFileName,
      pageCount: pages.length,
    });

    const result: GeneratedStudyPdf = {
      mode: "images",
      suggestedFileName,
      pageCount: pages.length,
      sizeBytes: nativeRes.sizeBytes || pdfBytes.byteLength,
      filePath: nativeRes.filePath,
      fileUri: nativeRes.fileUri,
      contentUri: nativeRes.contentUri,
      blob,
      objectUrl,
    };
    cachedPdfFingerprint = fingerprint;
    cachedPdfResult = result;
    return result;
  }

  const result: GeneratedStudyPdf = {
    mode: "images",
    suggestedFileName,
    pageCount: pages.length,
    sizeBytes: pdfBytes.byteLength,
    blob,
    objectUrl,
  };
  cachedPdfFingerprint = fingerprint;
  cachedPdfResult = result;
  return result;
}

/**
 * Shares the actual generated PDF file via Android's native Share Sheet (@capacitor/share
 * with FileProvider URI) or Web Share API where supported.
 */
export async function shareGeneratedStudyPdf(
  pdf: GeneratedStudyPdf,
  fileName: string,
  lang: "en" | "bn"
): Promise<{ shared: boolean; cancelled: boolean; unsupported?: boolean; error?: string }> {
  const safeName = fileName.trim().endsWith(".pdf") ? fileName.trim() : `${fileName.trim()}.pdf`;

  if (isNativePlatform()) {
    if (!pdf.fileUri) {
      return {
        shared: false,
        cancelled: false,
        error: lang === "bn" ? "PDF ফাইলটি পাওয়া যায়নি।" : "PDF file is not ready.",
      };
    }

    try {
      const { Share } = await import("@capacitor/share");
      await Share.share({
        title: safeName,
        files: [pdf.fileUri],
        dialogTitle: lang === "bn" ? "PDF শেয়ার করুন" : "Share PDF",
      });
      return { shared: true, cancelled: false };
    } catch (err: unknown) {
      const msg = String((err as { message?: string })?.message || err || "").toLowerCase();
      if (msg.includes("cancel") || msg.includes("dismiss")) {
        return { shared: false, cancelled: true };
      }
      return {
        shared: false,
        cancelled: false,
        error: lang === "bn" ? "শেয়ার করা যায়নি। আবার চেষ্টা করুন।" : "Could not open share sheet.",
      };
    }
  }

  // Web Share API (files)
  if (pdf.blob && pdf.mode === "images" && typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      const file = new File([pdf.blob], safeName, { type: "application/pdf" });
      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: safeName,
          files: [file],
        });
        return { shared: true, cancelled: false };
      }
    } catch (err: unknown) {
      const name = String((err as { name?: string })?.name || "");
      if (name === "AbortError") {
        return { shared: false, cancelled: true };
      }
      return {
        shared: false,
        cancelled: false,
        error: lang === "bn" ? "শেয়ার করা যায়নি।" : "Could not share PDF.",
      };
    }
  }

  return { shared: false, cancelled: false, unsupported: true };
}

/**
 * Downloads / saves the PDF to a user-chosen location:
 * - Android native: system "Save as" picker (ACTION_CREATE_DOCUMENT), zero broad storage permissions.
 * - Web: standard browser download (or Print-to-PDF window for typed Bangla HTML).
 */
export async function downloadGeneratedStudyPdf(
  pdf: GeneratedStudyPdf,
  customFileName: string
): Promise<{ saved: boolean; cancelled: boolean; error?: string }> {
  const safeName = customFileName.trim().endsWith(".pdf")
    ? customFileName.trim()
    : `${customFileName.trim() || "Study_Pages"}.pdf`;

  if (isNativePlatform()) {
    if (!pdf.filePath) {
      return { saved: false, cancelled: false, error: "PDF file is not ready." };
    }

    try {
      const res = await FocentiaNative.saveStudyPdfToUserLocation({
        filePath: pdf.filePath,
        suggestedFileName: safeName,
      });
      return {
        saved: Boolean(res.saved),
        cancelled: Boolean(res.cancelled),
      };
    } catch (err: unknown) {
      return {
        saved: false,
        cancelled: false,
        error: String((err as { message?: string })?.message || "Failed to save PDF."),
      };
    }
  }

  // Web: for typed HTML, open a print dialog so browser saves real vector PDF with full Bangla shaping
  if (pdf.mode === "typed" && pdf.typedHtml) {
    try {
      const printWin = window.open("", "_blank");
      if (printWin) {
        printWin.document.open();
        printWin.document.write(pdf.typedHtml);
        printWin.document.close();
        setTimeout(() => {
          try {
            printWin.focus();
            printWin.print();
          } catch {}
        }, 250);
        return { saved: true, cancelled: false };
      }
    } catch {
      // Fall through to HTML download
    }
  }

  if (pdf.objectUrl) {
    const a = document.createElement("a");
    a.href = pdf.objectUrl;
    a.download = pdf.mode === "typed" ? safeName.replace(/\.pdf$/i, ".html") : safeName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return { saved: true, cancelled: false };
  }

  return { saved: false, cancelled: false, error: "Nothing to download." };
}
