import {
  renderStructuredPageToHtml,
  STRUCTURED_PAGE_CSS,
} from "./structuredPageRenderer";
import {
  legacyTextToTypedBlocks,
  renderTypedBlocksToHtmlFragment,
  TYPED_PAGE_DOCUMENT_CSS,
} from "./typedPageRenderer";
import type { StudyPageRecord } from "./types";

export type PrintVersionChoice = "typed" | "original";

export interface PrintBuildPageInput {
  page: StudyPageRecord;
  /** Image src for Original pages (e.g. "page_0.jpg" in native cache folder or data URL on web). */
  originalImageSrc?: string;
}

export interface PrintDocumentResult {
  html: string;
  jobName: string;
  pdfFileName: string;
  typedCount: number;
  originalCount: number;
  totalSheets: number;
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
 * Sanitizes a note title to '<Note title> - Focentia.pdf' keeping ONLY
 * letters (any Unicode language), digits, spaces, and '.', '_', '-'.
 */
export function sanitizePrintFileName(noteTitle: string): string {
  const cleaned = (noteTitle || "Note")
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}\s._-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  const base = cleaned || "Note";
  return `${base} - Focentia.pdf`;
}

export function pageHasTypedContent(page: StudyPageRecord): boolean {
  if (page.structuredPage && Array.isArray(page.structuredPage.blocks) && page.structuredPage.blocks.length > 0) {
    return true;
  }
  if (page.typedBlocks && page.typedBlocks.length > 0) return true;
  if (page.typedText && page.typedText.trim().length > 0) return true;
  return false;
}

export function summarizePrintVersions(
  pages: StudyPageRecord[],
  version: PrintVersionChoice
): { typedCount: number; originalCount: number } {
  let typedCount = 0;
  let originalCount = 0;
  for (const p of pages) {
    if (version === "typed" && pageHasTypedContent(p)) {
      typedCount++;
    } else {
      originalCount++;
    }
  }
  return { typedCount, originalCount };
}

/**
 * Extracts already-loaded local KaTeX & bundled font CSS rules from document.styleSheets
 * so print HTML renders 100% offline from app bundle fonts (NEVER from network).
 */
export function extractBundledPrintCss(): string {
  if (typeof document === "undefined") return "";
  try {
    const rulesOut: string[] = [];
    const bengaliFontVar = getComputedStyle(document.body).getPropertyValue("--font-bengali").trim();
    if (bengaliFontVar) {
      rulesOut.push(`:root { --font-bengali: ${bengaliFontVar}; }`);
    }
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
        if (
          text.includes(".katex") ||
          text.includes("KaTeX") ||
          (text.includes("@font-face") &&
            (text.includes("woff2") || text.includes("Noto") || text.includes("KaTeX") || text.includes("Bengali")))
        ) {
          rulesOut.push(text);
        }
      }
    }
    return rulesOut.join("\n");
  } catch {
    return "";
  }
}

/**
 * Single source of truth for Print & Save-as-PDF HTML (Section 6.4).
 *
 * - Physical A4 units: 210mm x 297mm, pure white, fixed LIGHT theme, exact print color adjust.
 * - Original pages: processed scan image fitted with object-fit: contain inside 8mm margin.
 * - Typed pages: 18mm margin, 11.5pt base font, 1.5 line-height, H1 17pt, H2 14pt, H3 12.5pt,
 *   display math 1.05x, figures max 100% inner width and 40% sheet height, break-inside: avoid on blocks.
 * - Reuses the exact same block renderer as the screen; only the stylesheet differs.
 * - Waits for document.fonts.ready before signaling FocentiaPrintReady.onReady() to native WebView.
 */
export function buildPrintDocumentHtml(params: {
  noteTitle: string;
  items: PrintBuildPageInput[];
  version: PrintVersionChoice;
  lang: "en" | "bn";
  extraFontAndKatexCss?: string;
}): PrintDocumentResult {
  const { noteTitle, items, version, lang, extraFontAndKatexCss = "" } = params;
  const pdfFileName = sanitizePrintFileName(noteTitle);
  const jobName = pdfFileName.replace(/\.pdf$/i, "");

  let typedCount = 0;
  let originalCount = 0;

  const sections = items.map((item, idx) => {
    const { page, originalImageSrc } = item;
    const useTyped = version === "typed" && pageHasTypedContent(page);

    if (useTyped) {
      typedCount++;
      let bodyHtml = "";
      let contentClass = "sp-doc sp-print-doc";
      if (page.structuredPage && page.structuredPage.blocks.length > 0) {
        bodyHtml = renderStructuredPageToHtml(page.structuredPage).html;
      } else {
        contentClass = "tp-a4-content sp-print-legacy";
        const legacyBlocks =
          page.typedBlocks && page.typedBlocks.length > 0
            ? page.typedBlocks
            : legacyTextToTypedBlocks(page.typedText || "");
        bodyHtml = renderTypedBlocksToHtmlFragment(legacyBlocks, lang);
      }

      const pageLang = page.structuredPage?.pageLanguage === "bn" || lang === "bn" ? "bn" : "en";
      return `<section class="sheet sheet-typed" data-page-index="${idx}"><div class="${contentClass}" data-lang="${pageLang}">${bodyHtml}</div></section>`;
    }

    originalCount++;
    const imgSrc = originalImageSrc || "";
    if (!imgSrc) {
      return `<section class="sheet sheet-original" data-page-index="${idx}"><p class="sheet-empty">${escapeHtml(
        lang === "bn" ? "(খালি পৃষ্ঠা)" : "(Empty page)"
      )}</p></section>`;
    }

    return `<section class="sheet sheet-original" data-page-index="${idx}"><img class="sheet-scan-img" src="${escapeHtml(
      imgSrc
    )}" alt="Page ${idx + 1}" /></section>`;
  });

  const html = `<!DOCTYPE html>
<html lang="${lang === "bn" ? "bn" : "en"}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(jobName)}</title>
<style>
  @page {
    size: A4 portrait;
    margin: 0;
  }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #FFFFFF !important;
    color: #111827 !important;
    width: 210mm;
  }
  .sheet {
    width: 210mm;
    min-height: 297mm;
    background: #FFFFFF;
    margin: 0;
    break-after: page;
    page-break-after: always;
    position: relative;
  }
  .sheet:last-child {
    break-after: auto;
    page-break-after: auto;
  }
  .sheet-original {
    height: 297mm;
    padding: 8mm;
    display: flex;
    align-items: center;
    justify-content: center;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .sheet-scan-img {
    max-width: 194mm;
    max-height: 281mm;
    width: auto;
    height: auto;
    object-fit: contain;
    display: block;
  }
  .sheet-typed {
    padding: 14mm;
  }
  .sheet-empty {
    color: #6B7280;
    font-size: 11pt;
    font-style: italic;
  }
  ${extraFontAndKatexCss}
  ${TYPED_PAGE_DOCUMENT_CSS}
  ${STRUCTURED_PAGE_CSS}
  /* Physical A4 typography overrides for print — identical proportions to TypedPageSheet */
  .sp-print-doc {
    --sp-base: 10.8pt;
    --sp-lh: 1.6;
    --sp-lh-bn: 1.75;
    --sp-gap-scale: 1;
    --sp-page-h: 297mm;
    font-size: 10.8pt !important;
    line-height: 1.6 !important;
    color: #111827 !important;
  }
  .sp-print-doc[data-lang="bn"] {
    line-height: 1.75 !important;
  }
  .sp-print-doc .sp-math-block { font-size: 1.04em !important; }
  .sp-print-doc .sp-figure img {
    max-width: 100%;
    max-height: 118mm; /* 40% of 297mm A4 sheet height */
    object-fit: contain;
  }
  .sp-print-legacy {
    font-size: 11.5pt !important;
    line-height: 1.5 !important;
  }
</style>
</head>
<body>
${sections.join("\n")}
<script>
(function() {
  function signalReady() {
    if (window.FocentiaPrintReady && typeof window.FocentiaPrintReady.onReady === "function") {
      window.FocentiaPrintReady.onReady();
    }
  }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function() {
      setTimeout(signalReady, 80);
    }).catch(function() {
      setTimeout(signalReady, 80);
    });
  } else {
    window.addEventListener("load", function() {
      setTimeout(signalReady, 120);
    });
  }
})();
</script>
</body>
</html>`;

  return {
    html,
    jobName,
    pdfFileName,
    typedCount,
    originalCount,
    totalSheets: items.length,
  };
}
