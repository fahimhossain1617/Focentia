import type { StructuredBlock, StructuredPage, StudyPagesOcrResponse } from "./types";

export interface DensePageSliceRect {
  label: "header" | "left_column" | "right_column" | "top" | "bottom";
  /** Pixel coordinates in source image */
  x: number;
  y: number;
  width: number;
  height: number;
}

function isInkPixel(rgba: Uint8ClampedArray, idx: number): boolean {
  const r = rgba[idx];
  const g = rgba[idx + 1];
  const b = rgba[idx + 2];
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  return luma < 210 || chroma > 28;
}

/**
 * Finds the widest clean horizontal whitespace gap in [yMin, yMax] so slicing
 * never cuts through a text line, MCQ option, or table row.
 */
export function findCleanHorizontalSplitY(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  yMinRatio?: number;
  yMaxRatio?: number;
  xStartRatio?: number;
  xEndRatio?: number;
}): number {
  const {
    rgba,
    width,
    height,
    yMinRatio = 0.42,
    yMaxRatio = 0.58,
    xStartRatio = 0.05,
    xEndRatio = 0.95,
  } = params;

  const y0 = Math.max(1, Math.floor(height * yMinRatio));
  const y1 = Math.min(height - 2, Math.ceil(height * yMaxRatio));
  const x0 = Math.max(0, Math.floor(width * xStartRatio));
  const x1 = Math.min(width, Math.ceil(width * xEndRatio));

  const rowInk = new Uint32Array(y1 - y0 + 1);
  for (let y = y0; y <= y1; y++) {
    let count = 0;
    for (let x = x0; x < x1; x += 2) {
      if (isInkPixel(rgba, (y * width + x) * 4)) count++;
    }
    rowInk[y - y0] = count;
  }

  // Find longest contiguous run of clean (0-ink or <=1-pixel noise) rows
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;

  for (let i = 0; i < rowInk.length; i++) {
    if (rowInk[i] <= 1) {
      if (curStart === -1) curStart = i;
      curLen++;
      if (curLen > bestLen) {
        bestLen = curLen;
        bestStart = curStart;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }

  if (bestStart !== -1 && bestLen >= 4) {
    return y0 + bestStart + Math.floor(bestLen / 2);
  }

  // Fallback: row with minimum ink nearest to midpoint
  const midIdx = Math.floor(rowInk.length / 2);
  let minIdx = midIdx;
  let minVal = rowInk[midIdx];
  for (let i = 0; i < rowInk.length; i++) {
    if (rowInk[i] < minVal || (rowInk[i] === minVal && Math.abs(i - midIdx) < Math.abs(minIdx - midIdx))) {
      minVal = rowInk[i];
      minIdx = i;
    }
  }
  return y0 + minIdx;
}

/**
 * Detects whether a page has a two-column layout (with optional full-width top header/table)
 * and computes clean whitespace-aligned slices in exact reading order:
 * - If 2-column: [header (if present), left_column, right_column]
 * - If 1-column: [top, bottom] at cleanest horizontal whitespace gap
 */
export function computeDensePageSlices(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}): DensePageSliceRect[] {
  const { rgba, width, height } = params;
  const xStart = Math.floor(width * 0.43);
  const xEnd = Math.ceil(width * 0.57);

  // Check if there is a full-width header/table in top 10%..38% followed by a clean gap
  const scanTopY = Math.floor(height * 0.08);
  const scanBotY = Math.floor(height * 0.42);
  let headerEndY = 0;
  let bestGapScore = 0;

  // Look for a horizontal gap >= 10px in [8%..40%] that separates wide top content from 2-column body
  let runStart = -1;
  let runLen = 0;
  for (let y = scanTopY; y <= scanBotY; y++) {
    let ink = 0;
    for (let x = Math.floor(width * 0.06); x < Math.ceil(width * 0.94); x += 2) {
      if (isInkPixel(rgba, (y * width + x) * 4)) ink++;
    }
    if (ink <= 1) {
      if (runStart === -1) runStart = y;
      runLen++;
      if (runLen > bestGapScore && runLen >= 10) {
        bestGapScore = runLen;
        headerEndY = runStart + Math.floor(runLen / 2);
      }
    } else {
      runStart = -1;
      runLen = 0;
    }
  }

  // Test for vertical column gutter in [43%..57%] width across body [bodyY0 .. 95%]
  const detectVerticalSplit = (bodyY0: number): number | null => {
    const y0 = Math.max(0, bodyY0);
    const y1 = Math.floor(height * 0.95);
    const totalRows = Math.max(1, Math.ceil((y1 - y0) / 3));

    const colInkRatio = new Float32Array(xEnd - xStart + 1);
    let hasLeftContent = false;
    let hasRightContent = false;

    for (let y = y0; y < y1; y += 3) {
      for (let x = Math.floor(width * 0.1); x < Math.floor(width * 0.4); x += 4) {
        if (isInkPixel(rgba, (y * width + x) * 4)) {
          hasLeftContent = true;
          break;
        }
      }
      for (let x = Math.ceil(width * 0.6); x < Math.ceil(width * 0.9); x += 4) {
        if (isInkPixel(rgba, (y * width + x) * 4)) {
          hasRightContent = true;
          break;
        }
      }
      if (hasLeftContent && hasRightContent) break;
    }
    if (!hasLeftContent || !hasRightContent) return null;

    for (let x = xStart; x <= xEnd; x++) {
      let inkRows = 0;
      for (let y = y0; y < y1; y += 3) {
        if (isInkPixel(rgba, (y * width + x) * 4)) inkRows++;
      }
      colInkRatio[x - xStart] = inkRows / totalRows;
    }

    // Either a >= 10px clean whitespace gutter (< 2% ink rows) OR a 1-3px vertical rule line flanked by >= 5px clean whitespace
    let bestStart = -1;
    let bestLen = 0;
    let curStart = -1;
    let curLen = 0;
    for (let i = 0; i < colInkRatio.length; i++) {
      if (colInkRatio[i] <= 0.025) {
        if (curStart === -1) curStart = i;
        curLen++;
        if (curLen > bestLen) {
          bestLen = curLen;
          bestStart = curStart;
        }
      } else {
        curStart = -1;
        curLen = 0;
      }
    }
    if (bestStart !== -1 && bestLen >= 10) {
      return xStart + bestStart + Math.floor(bestLen / 2);
    }

    // Check for vertical divider line (e.g. column-rule) flanked by clean whitespace
    for (let i = 6; i < colInkRatio.length - 6; i++) {
      if (colInkRatio[i] > 0.35) {
        const leftClean =
          colInkRatio[i - 6] <= 0.03 &&
          colInkRatio[i - 4] <= 0.03 &&
          colInkRatio[i - 2] <= 0.03;
        const rightClean =
          colInkRatio[i + 2] <= 0.03 &&
          colInkRatio[i + 4] <= 0.03 &&
          colInkRatio[i + 6] <= 0.03;
        if (leftClean && rightClean) {
          return xStart + i;
        }
      }
    }

    return null;
  };

  // Try full-page 2-column first, then below headerEndY if a header/table exists
  const fullColSplit = detectVerticalSplit(Math.floor(height * 0.05));
  if (fullColSplit !== null) {
    return [
      { label: "left_column", x: 0, y: 0, width: fullColSplit, height },
      { label: "right_column", x: fullColSplit, y: 0, width: width - fullColSplit, height },
    ];
  }

  if (headerEndY > Math.floor(height * 0.08)) {
    const bodyColSplit = detectVerticalSplit(headerEndY);
    if (bodyColSplit !== null) {
      return [
        { label: "header", x: 0, y: 0, width, height: headerEndY },
        {
          label: "left_column",
          x: 0,
          y: headerEndY,
          width: bodyColSplit,
          height: height - headerEndY,
        },
        {
          label: "right_column",
          x: bodyColSplit,
          y: headerEndY,
          width: width - bodyColSplit,
          height: height - headerEndY,
        },
      ];
    }
  }

  // Single-column dense page: split horizontally at cleanest whitespace gap
  const splitY = findCleanHorizontalSplitY({ rgba, width, height });
  return [
    { label: "top", x: 0, y: 0, width, height: splitY },
    { label: "bottom", x: 0, y: splitY, width, height: height - splitY },
  ];
}

function blockSignature(block: StructuredBlock): string {
  if (block.type === "math" || block.type === "equation") {
    return `math:${(block.latex || "").replace(/\s+/g, "")}`;
  }
  if (block.type === "table") {
    return `table:${(block.rows || [])
      .map((r) => r.map((c) => c.map((x) => x.value).join("")).join("|"))
      .join(";")}`;
  }
  const text = (block.runs || []).map((r) => r.value).join("").replace(/\s+/g, " ").trim();
  const prefix = block.listMarker || block.label || "";
  return `${block.type}:${prefix}:${text}`;
}

export function mergeSectionedOcrResults(
  sections: Array<{
    slice: DensePageSliceRect;
    fullWidth: number;
    fullHeight: number;
    response: StudyPagesOcrResponse;
  }>
): StudyPagesOcrResponse {
  const mergedBlocks: StructuredBlock[] = [];
  const seen = new Set<string>();
  const textParts: string[] = [];
  let pageLanguage: StructuredPage["pageLanguage"] = "mixed";
  let lastProvider: string | undefined;
  let lastModel: string | undefined;
  let lastPromptVersion: string | undefined;

  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const { slice, fullWidth, fullHeight, response } = sections[sIdx];
    if (sIdx === 0 && response.page?.pageLanguage) {
      pageLanguage = response.page.pageLanguage;
    } else if (response.page?.pageLanguage && response.page.pageLanguage !== pageLanguage) {
      pageLanguage = "mixed";
    }
    if (response.provider) lastProvider = response.provider;
    if (response.model) lastModel = response.model;
    if (response.promptVersion) lastPromptVersion = response.promptVersion;
    if (response.text) textParts.push(response.text);

    const blocks = response.page?.blocks || [];
    for (const blk of blocks) {
      const sig = blockSignature(blk);
      if (sig.length > 10 && seen.has(sig)) continue;
      if (sig.length > 10) seen.add(sig);

      let remappedBbox = blk.bbox;
      if (Array.isArray(blk.bbox) && blk.bbox.length === 4) {
        const yOff = (slice.y / fullHeight) * 1000;
        const yScale = slice.height / fullHeight;
        const xOff = (slice.x / fullWidth) * 1000;
        const xScale = slice.width / fullWidth;
        remappedBbox = [
          Math.max(0, Math.min(1000, Math.round(yOff + blk.bbox[0] * yScale))),
          Math.max(0, Math.min(1000, Math.round(xOff + blk.bbox[1] * xScale))),
          Math.max(0, Math.min(1000, Math.round(yOff + blk.bbox[2] * yScale))),
          Math.max(0, Math.min(1000, Math.round(xOff + blk.bbox[3] * xScale))),
        ];
      }

      mergedBlocks.push({
        ...blk,
        id: `sec${sIdx}_${mergedBlocks.length}_${blk.type}`,
        bbox: remappedBbox,
      });
    }
  }

  return {
    page: {
      pageLanguage,
      blocks: mergedBlocks,
    },
    text: textParts.join("\n\n"),
    diagrams: sections.flatMap((s) => s.response.diagrams || []),
    provider: lastProvider,
    model: lastModel,
    promptVersion: lastPromptVersion,
  };
}
