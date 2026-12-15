import { PDFDocument, rgb } from "pdf-lib";
import { isNativePlatform } from "../../lib/backendUrl";
import { FocentiaNative } from "../../plugins/focentia-native";
import { pageBlobToRotatedJpegDataUrl } from "./studyPagesService";
import type { StudyPageRecord } from "./types";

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

/**
 * Builds clean A4 HTML for Typed Text PDF export.
 * Uses Android/Web native HarfBuzz text shaping so Bangla conjuncts
 * (e.g., ক্ষ, ন্ত্র, স্ত্রী, কর্ম) render accurately without garbling.
 */
export function buildTypedTextHtml(
  noteTitle: string,
  pages: StudyPageRecord[],
  lang: "en" | "bn"
): string {
  const dateStr = new Date().toLocaleDateString(lang === "bn" ? "bn-BD" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  const sections = pages
    .map((page, index) => {
      const pageNum = page.pageOrder + 1;
      const bodyText = (page.typedText || "").trim();
      const paragraphs = bodyText
        ? bodyText
            .split(/\n{2,}/)
            .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br/>")}</p>`)
            .join("")
        : `<p class="empty">${lang === "bn" ? "(এই পৃষ্ঠায় টাইপ করা টেক্সট নেই)" : "(No typed text on this page)"}</p>`;

      const diagramsHtml = (page.diagrams || [])
        .map((d) => {
          const caption = d.label ? `<div class="caption">${escapeHtml(d.label)}</div>` : "";
          if (d.aiRedrawApproved && d.aiRedrawSvg) {
            return `<figure class="diagram"><div class="svg-box">${d.aiRedrawSvg}</div>${caption}</figure>`;
          }
          if (d.croppedDataUrl) {
            return `<figure class="diagram"><img src="${d.croppedDataUrl}" alt="${escapeHtml(d.label || "Diagram")}" />${caption}</figure>`;
          }
          return "";
        })
        .join("");

      const pageBreakClass = index > 0 ? " page-section" : "";
      const pageLabel = lang === "bn" ? `পৃষ্ঠা ${pageNum}` : `Page ${pageNum}`;

      return `
        <section class="section${pageBreakClass}">
          <div class="page-badge">${escapeHtml(pageLabel)}</div>
          <div class="content">${paragraphs}</div>
          ${diagramsHtml}
        </section>
      `;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="${lang === "bn" ? "bn" : "en"}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=794, initial-scale=1.0" />
<title>${escapeHtml(noteTitle)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 36px 42px;
    background: #ffffff;
    color: #0f172a;
    font-family: "Noto Sans Bengali", "Hind Siliguri", "SolaimanLipi", "Kalpurush", "Segoe UI", Roboto, Arial, sans-serif;
    font-size: 14.5px;
    line-height: 1.75;
    word-break: break-word;
  }
  header {
    border-bottom: 1.5px solid #e2e8f0;
    padding-bottom: 12px;
    margin-bottom: 22px;
  }
  h1 {
    margin: 0 0 4px 0;
    font-size: 22px;
    font-weight: 700;
    color: #0f172a;
  }
  .meta {
    font-size: 12px;
    color: #64748b;
  }
  .section {
    margin-bottom: 24px;
    padding-bottom: 18px;
    border-bottom: 1px dashed #e2e8f0;
  }
  .section:last-child {
    border-bottom: none;
  }
  .page-badge {
    display: inline-block;
    font-size: 11px;
    font-weight: 700;
    color: #1d4ed8;
    background: #eff6ff;
    border: 1px solid #bfdbfe;
    border-radius: 999px;
    padding: 2px 10px;
    margin-bottom: 10px;
  }
  p {
    margin: 0 0 10px 0;
  }
  .empty {
    color: #94a3b8;
    font-style: italic;
  }
  .diagram {
    margin: 14px 0;
    padding: 10px;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    text-align: center;
    page-break-inside: avoid;
  }
  .diagram img {
    max-width: 100%;
    max-height: 360px;
    height: auto;
    display: block;
    margin: 0 auto;
    border-radius: 6px;
  }
  .svg-box svg {
    max-width: 100%;
    max-height: 320px;
    height: auto;
    display: block;
    margin: 0 auto;
  }
  .caption {
    margin-top: 6px;
    font-size: 11.5px;
    color: #475569;
  }
</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(noteTitle)}</h1>
    <div class="meta">${escapeHtml(dateStr)} • ${pages.length} ${lang === "bn" ? "পৃষ্ঠা" : pages.length === 1 ? "page" : "pages"}</div>
  </header>
  ${sections}
</body>
</html>`;
}

/**
 * Generates an A4 PDF from selected/all study pages in order.
 * - Image mode: pdf-lib A4 pages with compressed JPEG images (reasonable file size).
 * - Typed mode: Android native WebView -> PdfDocument (HarfBuzz Bangla shaping),
 *   with HTML print/download fallback on web.
 */
export async function generateStudyPdf(params: {
  noteTitle: string;
  pages: StudyPageRecord[];
  mode: StudyPdfMode;
  lang: "en" | "bn";
}): Promise<GeneratedStudyPdf> {
  const { noteTitle, pages, mode, lang } = params;
  const suggestedFileName = buildSuggestedPdfFileName(noteTitle, mode);

  if (mode === "typed") {
    const html = buildTypedTextHtml(noteTitle, pages, lang);
    if (isNativePlatform()) {
      const nativeRes = await FocentiaNative.renderHtmlToPdf({
        html,
        fileName: suggestedFileName,
      });
      return {
        mode: "typed",
        suggestedFileName,
        pageCount: nativeRes.pageCount || pages.length,
        sizeBytes: nativeRes.sizeBytes,
        filePath: nativeRes.filePath,
        fileUri: nativeRes.fileUri,
        contentUri: nativeRes.contentUri,
        typedHtml: html,
      };
    }

    // Web: keep self-contained HTML for native browser print/save-as-PDF (preserves Bangla conjuncts!)
    const htmlBlob = new Blob([html], { type: "text/html;charset=utf-8" });
    return {
      mode: "typed",
      suggestedFileName,
      pageCount: pages.length,
      sizeBytes: htmlBlob.size,
      blob: htmlBlob,
      objectUrl: URL.createObjectURL(htmlBlob),
      typedHtml: html,
    };
  }

  // Image pages -> A4 PDF via pdf-lib
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(noteTitle || "Study Pages");
  pdfDoc.setCreator("Focentia Study Pages");

  for (const pageRecord of pages) {
    // Max 1400px & quality 0.78 keeps multi-page PDFs sharp while keeping file size reasonable
    const jpegDataUrl = await pageBlobToRotatedJpegDataUrl(
      pageRecord.imageBlob,
      pageRecord.rotation,
      1400,
      0.78
    );
    const jpegBytes = dataUrlToUint8Array(jpegDataUrl);
    const embedded = await pdfDoc.embedJpg(jpegBytes);

    const page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    // Clean white page background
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

    page.drawImage(embedded, {
      x,
      y,
      width: drawW,
      height: drawH,
    });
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

    return {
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
  }

  return {
    mode: "images",
    suggestedFileName,
    pageCount: pages.length,
    sizeBytes: pdfBytes.byteLength,
    blob,
    objectUrl,
  };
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
