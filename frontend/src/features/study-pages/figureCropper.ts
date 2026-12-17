/**
 * High-precision Figure & 2D Crop Engine (Problem 5).
 *
 * 1. Pure bbox overlap exclusion: shrinks figure bbox if it overlaps any text bbox by >30% of that text box.
 * 2. Pixel-level shrink-wrap on the CLEAN processed page:
 *    - Pads 2.5%, clamps to page
 *    - Ignores 4% edge strips (spiral binding, page border, shadow)
 *    - Shrink-wraps to the actual ink bounding box (non-white pixels) while keeping labels intact
 *    - Crops at FULL resolution (zero downscaling before crop), saved as PNG or JPEG @ 90%.
 */

export type NormalizedBbox = [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0..1000

function boxArea(b: NormalizedBbox): number {
  return Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
}

function intersectionBox(a: NormalizedBbox, b: NormalizedBbox): NormalizedBbox | null {
  const ymin = Math.max(a[0], b[0]);
  const xmin = Math.max(a[1], b[1]);
  const ymax = Math.min(a[2], b[2]);
  const xmax = Math.min(a[3], b[3]);
  if (ymax <= ymin || xmax <= xmin) return null;
  return [ymin, xmin, ymax, xmax];
}

/**
 * Pure function (unit-tested):
 * If `figureBbox` overlaps any `textBbox` by more than 30% of that text box's area,
 * shrinks `figureBbox` on the side that excludes the text while retaining maximum figure area.
 */
export function shrinkFigureBboxExcludingText(
  figureBbox: NormalizedBbox,
  textBboxes: NormalizedBbox[]
): NormalizedBbox {
  let [ymin, xmin, ymax, xmax] = figureBbox;

  for (const tb of textBboxes) {
    const tArea = boxArea(tb);
    if (tArea <= 0) continue;
    const inter = intersectionBox([ymin, xmin, ymax, xmax], tb);
    if (!inter) continue;
    const overlapRatio = boxArea(inter) / tArea;
    if (overlapRatio <= 0.3) continue;

    // Evaluate 4 candidate trims (push top down, bottom up, left right, right left)
    // and pick the valid one that preserves the largest remaining figure area.
    const candidates: NormalizedBbox[] = [
      [Math.min(ymax - 10, tb[2] + 4), xmin, ymax, xmax], // exclude text above
      [ymin, xmin, Math.max(ymin + 10, tb[0] - 4), xmax], // exclude text below
      [ymin, Math.min(xmax - 10, tb[3] + 4), ymax, xmax], // exclude text on left
      [ymin, xmin, ymax, Math.max(xmin + 10, tb[1] - 4)], // exclude text on right
    ];

    let best: NormalizedBbox | null = null;
    let bestArea = -1;
    for (const c of candidates) {
      if (c[2] - c[0] < 25 || c[3] - c[1] < 25) continue;
      // Verify the candidate actually reduces overlap with this text box below 30%
      const cInter = intersectionBox(c, tb);
      const cRatio = cInter ? boxArea(cInter) / tArea : 0;
      if (cRatio <= 0.3) {
        const a = boxArea(c);
        if (a > bestArea) {
          bestArea = a;
          best = c;
        }
      }
    }

    if (best) {
      [ymin, xmin, ymax, xmax] = best;
    }
  }

  return [
    Math.max(0, Math.min(990, Math.round(ymin))),
    Math.max(0, Math.min(990, Math.round(xmin))),
    Math.max(10, Math.min(1000, Math.round(ymax))),
    Math.max(10, Math.min(1000, Math.round(xmax))),
  ];
}

/**
 * Pure pixel ink-bounds detector (unit-testable with synthetic RGBA buffers).
 * Scans a region of an RGBA image for non-white ink pixels while ignoring
 * the outermost `edgeIgnoreRatio` (default 4%) of the full page to reject spiral bindings & page borders.
 */
export function findInkBoundingBoxInRegion(params: {
  rgba: Uint8ClampedArray;
  pageWidth: number;
  pageHeight: number;
  regionX: number;
  regionY: number;
  regionW: number;
  regionH: number;
  edgeIgnoreRatio?: number;
}): { x: number; y: number; width: number; height: number } {
  const {
    rgba,
    pageWidth,
    pageHeight,
    regionX,
    regionY,
    regionW,
    regionH,
    edgeIgnoreRatio = 0.04,
  } = params;

  const ignoreX = Math.round(pageWidth * edgeIgnoreRatio);
  const ignoreY = Math.round(pageHeight * edgeIgnoreRatio);

  const scanX0 = Math.max(ignoreX, Math.max(0, regionX));
  const scanY0 = Math.max(ignoreY, Math.max(0, regionY));
  const scanX1 = Math.min(pageWidth - ignoreX, Math.min(pageWidth, regionX + regionW));
  const scanY1 = Math.min(pageHeight - ignoreY, Math.min(pageHeight, regionY + regionH));

  let minX = scanX1;
  let minY = scanY1;
  let maxX = scanX0;
  let maxY = scanY0;
  let inkFound = false;

  for (let y = scanY0; y < scanY1; y++) {
    for (let x = scanX0; x < scanX1; x++) {
      const idx = (y * pageWidth + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      // Ink or colored mark (excludes white/near-white paper)
      if (luma < 236 || chroma > 22) {
        inkFound = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!inkFound || maxX - minX < 8 || maxY - minY < 8) {
    // Fallback to edge-clamped region if no ink detected
    const fx = Math.max(ignoreX, regionX);
    const fy = Math.max(ignoreY, regionY);
    const fw = Math.max(16, Math.min(pageWidth - ignoreX, regionX + regionW) - fx);
    const fh = Math.max(16, Math.min(pageHeight - ignoreY, regionY + regionH) - fy);
    return { x: fx, y: fy, width: fw, height: fh };
  }

  // Keep a small clean padding around the ink so labels (A, B, P1, angle marks) are never clipped
  const pad = Math.max(6, Math.round(Math.max(pageWidth, pageHeight) * 0.008));
  const finalX = Math.max(ignoreX, minX - pad);
  const finalY = Math.max(ignoreY, minY - pad);
  const finalX1 = Math.min(pageWidth - ignoreX, maxX + pad);
  const finalY1 = Math.min(pageHeight - ignoreY, maxY + pad);

  return {
    x: finalX,
    y: finalY,
    width: Math.max(16, finalX1 - finalX),
    height: Math.max(16, finalY1 - finalY),
  };
}

/**
 * Crops a figure or 2D handwritten region from a full-resolution CLEAN page canvas.
 * - Excludes overlapping text bboxes (>30% overlap)
 * - Pads 2.5% and shrink-wraps to ink while ignoring 4% page edge strips (spiral binding)
 * - Cuts at full resolution with zero downscaling before crop
 * - Saves as PNG (for crisp line art) or JPEG quality 0.90 if large.
 */
export function cropFigureFromCleanCanvas(params: {
  canvas: HTMLCanvasElement;
  bbox: NormalizedBbox;
  textBboxes?: NormalizedBbox[];
  isFigure?: boolean;
}): { dataUrl: string; naturalWidth: number; naturalHeight: number } {
  const { canvas, bbox, textBboxes = [], isFigure = true } = params;
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  const refinedBbox =
    isFigure && textBboxes.length > 0
      ? shrinkFigureBboxExcludingText(bbox, textBboxes)
      : bbox;

  // Pad 2.5% and clamp to page
  const padY = 25; // 2.5% of 1000
  const padX = 25;
  const y0 = Math.max(0, refinedBbox[0] - padY);
  const x0 = Math.max(0, refinedBbox[1] - padX);
  const y1 = Math.min(1000, refinedBbox[2] + padY);
  const x1 = Math.min(1000, refinedBbox[3] + padX);

  const rx = Math.round((x0 / 1000) * W);
  const ry = Math.round((y0 / 1000) * H);
  const rw = Math.max(16, Math.round(((x1 - x0) / 1000) * W));
  const rh = Math.max(16, Math.round(((y1 - y0) / 1000) * H));

  const fullRgba = ctx.getImageData(0, 0, W, H).data;
  const tight = findInkBoundingBoxInRegion({
    rgba: fullRgba,
    pageWidth: W,
    pageHeight: H,
    regionX: rx,
    regionY: ry,
    regionW: rw,
    regionH: rh,
    edgeIgnoreRatio: 0.04,
  });

  const outCanvas = document.createElement("canvas");
  outCanvas.width = tight.width;
  outCanvas.height = tight.height;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) throw new Error("Canvas 2D context unavailable");

  outCtx.fillStyle = "#FFFFFF";
  outCtx.fillRect(0, 0, tight.width, tight.height);
  outCtx.drawImage(
    canvas,
    tight.x,
    tight.y,
    tight.width,
    tight.height,
    0,
    0,
    tight.width,
    tight.height
  );

  // Save as JPEG quality 0.90 (or PNG if small crisp diagram)
  const pngUrl = outCanvas.toDataURL("image/png");
  const dataUrl = pngUrl.length <= 240_000 ? pngUrl : outCanvas.toDataURL("image/jpeg", 0.9);

  return {
    dataUrl,
    naturalWidth: tight.width,
    naturalHeight: tight.height,
  };
}
