import type { StudyDiagramBox } from "./types";

export interface GrayscaleImage {
  width: number;
  height: number;
  /** Luminance values 0..255 (row-major, length = width * height). */
  luma: Uint8Array;
}

export interface RefineDiagramOptions {
  /** Initial safety margin fraction of page width/height (default 0.05 = 5%). */
  safetyMargin?: number;
  /** Uniform comfortable padding added after trimming whitespace (default 0.025 = 2.5%). */
  finalPadding?: number;
  /** Maximum extra expansion per side when ink touches crop edges (default 0.20 = 20%). */
  maxEdgeExpansion?: number;
}

/**
 * Converts RGBA pixel buffer (from Canvas ImageData) to a fast luminance Uint8Array.
 */
export function rgbaToGrayscale(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): GrayscaleImage {
  const len = width * height;
  const luma = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const o = i * 4;
    // Standard Rec. 601 luma
    luma[i] = Math.round(0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]);
  }
  return { width, height, luma };
}

/**
 * Computes an adaptive ink threshold from page paper brightness so both dark pen
 * and lighter pencil/thin geometric lines are reliably detected.
 */
function computeInkThreshold(img: GrayscaleImage): number {
  const { luma } = img;
  // Sample histogram (stride for speed)
  const hist = new Uint32Array(256);
  const stride = Math.max(1, Math.floor(luma.length / 20000));
  let total = 0;
  for (let i = 0; i < luma.length; i += stride) {
    hist[luma[i]]++;
    total++;
  }
  // 75th percentile represents paper background luminance
  const target = Math.floor(total * 0.75);
  let acc = 0;
  let paperLuma = 240;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= target) {
      paperLuma = v;
      break;
    }
  }
  return Math.max(95, Math.min(218, paperLuma - 34));
}

/**
 * Detects spiral-binding / punch-hole strips on the left or right edge and dark
 * page-border shadows along all 4 edges, returning safe content bounds in pixel coordinates.
 */
function detectSafeContentBounds(
  img: GrayscaleImage,
  threshold: number
): { minX: number; maxX: number; minY: number; maxY: number } {
  const { width, height, luma } = img;

  const colDarkFraction = (x: number, y0: number, y1: number): number => {
    let dark = 0;
    const count = Math.max(1, y1 - y0);
    for (let y = y0; y < y1; y++) {
      if (luma[y * width + x] < threshold) dark++;
    }
    return dark / count;
  };

  const rowDarkFraction = (y: number, x0: number, x1: number): number => {
    let dark = 0;
    const count = Math.max(1, x1 - x0);
    const rowOff = y * width;
    for (let x = x0; x < x1; x++) {
      if (luma[rowOff + x] < threshold) dark++;
    }
    return dark / count;
  };

  // Detect dark edge shadow or spiral-binding strip on left (up to 14% of width)
  const maxSpiralX = Math.floor(width * 0.14);
  let minX = 0;
  let maxX = width - 1;

  // Check periodic vertical dark runs characteristic of spiral rings on left edge
  const scanEdgeForSpiral = (fromLeft: boolean): number => {
    let lastSpiralCol = -1;
    let consecutiveClear = 0;
    const clearNeeded = Math.max(4, Math.round(width * 0.015));

    for (let step = 0; step < maxSpiralX; step++) {
      const x = fromLeft ? step : width - 1 - step;
      // Count dark/light transitions along this column (spiral holes create many vertical transitions)
      let transitions = 0;
      let darkCount = 0;
      let prevDark = false;
      const yStart = Math.floor(height * 0.05);
      const yEnd = Math.floor(height * 0.95);
      for (let y = yStart; y < yEnd; y++) {
        const isDark = luma[y * width + x] < threshold;
        if (isDark) darkCount++;
        if (isDark !== prevDark) {
          transitions++;
          prevDark = isDark;
        }
      }
      const density = darkCount / Math.max(1, yEnd - yStart);
      const isEdgeShadow = step < Math.round(width * 0.02) && density > 0.45;
      // Spiral rings produce either high periodic transitions (>= 14) or dense dark border
      const isSpiralCol = (transitions >= 14 && density >= 0.06) || isEdgeShadow;

      if (isSpiralCol) {
        lastSpiralCol = step;
        consecutiveClear = 0;
      } else if (lastSpiralCol >= 0) {
        consecutiveClear++;
        if (consecutiveClear >= clearNeeded) break;
      } else if (step > Math.round(width * 0.04)) {
        // No spiral detected near the outer 4% edge
        break;
      }
    }

    if (lastSpiralCol >= 0) {
      return lastSpiralCol + Math.max(2, Math.round(width * 0.01));
    }
    return 0;
  };

  minX = Math.min(maxSpiralX, scanEdgeForSpiral(true));
  maxX = Math.max(width - 1 - maxSpiralX, width - 1 - scanEdgeForSpiral(false));

  // Trim dark scanner border shadows at very top/bottom (outer 2.5%)
  const maxBorderY = Math.floor(height * 0.025);
  let minY = 0;
  let maxY = height - 1;
  for (let y = 0; y < maxBorderY; y++) {
    if (rowDarkFraction(y, minX, maxX) > 0.5) minY = y + 1;
    else break;
  }
  for (let y = height - 1; y > height - 1 - maxBorderY; y--) {
    if (rowDarkFraction(y, minX, maxX) > 0.5) maxY = y - 1;
    else break;
  }

  // Also trim solid dark shadow columns on very outer 2% if not caught above
  const maxBorderX = Math.floor(width * 0.02);
  for (let x = minX; x < maxBorderX; x++) {
    if (colDarkFraction(x, minY, maxY) > 0.55) minX = x + 1;
    else break;
  }
  for (let x = maxX; x > width - 1 - maxBorderX; x--) {
    if (colDarkFraction(x, minY, maxY) > 0.55) maxX = x - 1;
    else break;
  }

  return { minX, maxX, minY, maxY };
}

interface ComponentStats {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  pixelCount: number;
}

/**
 * Labels 8-connected ink components inside [x0..x1, y0..y1] and returns their bounding stats.
 */
function findInkComponents(
  img: GrayscaleImage,
  threshold: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): ComponentStats[] {
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  if (cw <= 0 || ch <= 0) return [];

  const visited = new Uint8Array(cw * ch);
  const queueX = new Int32Array(cw * ch);
  const queueY = new Int32Array(cw * ch);
  const components: ComponentStats[] = [];

  for (let ly = 0; ly < ch; ly++) {
    const gy = y0 + ly;
    const rowOff = gy * img.width;
    for (let lx = 0; lx < cw; lx++) {
      const idx = ly * cw + lx;
      if (visited[idx]) continue;
      if (img.luma[rowOff + (x0 + lx)] >= threshold) continue;

      // BFS flood fill (8-connected)
      let head = 0;
      let tail = 0;
      queueX[tail] = lx;
      queueY[tail] = ly;
      tail++;
      visited[idx] = 1;

      let cMinX = lx;
      let cMaxX = lx;
      let cMinY = ly;
      let cMaxY = ly;
      let count = 0;

      while (head < tail) {
        const cx = queueX[head];
        const cy = queueY[head];
        head++;
        count++;
        if (cx < cMinX) cMinX = cx;
        if (cx > cMaxX) cMaxX = cx;
        if (cy < cMinY) cMinY = cy;
        if (cy > cMaxY) cMaxY = cy;

        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= ch) continue;
          const nRowOff = (y0 + ny) * img.width;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= cw) continue;
            const nIdx = ny * cw + nx;
            if (visited[nIdx]) continue;
            if (img.luma[nRowOff + (x0 + nx)] < threshold) {
              visited[nIdx] = 1;
              queueX[tail] = nx;
              queueY[tail] = ny;
              tail++;
            }
          }
        }
      }

      // Ignore 1-2px dust specks
      if (count >= 3) {
        components.push({
          minX: x0 + cMinX,
          maxX: x0 + cMaxX,
          minY: y0 + cMinY,
          maxY: y0 + cMaxY,
          pixelCount: count,
        });
      }
    }
  }

  return components;
}

/**
 * Post-processes an AI-predicted normalized figure box using real pixel analysis:
 * 1. Excludes spiral-binding / punch-hole strips and dark page-edge shadows.
 * 2. Expands the AI box by a safety margin (~5% per side).
 * 3. Expands any edge where dark ink pixels still touch the border (until ink clears the edge).
 * 4. Separates stray neighbouring prose text bands at the top/bottom using horizontal whitespace gaps
 *    + connected-component analysis, without cutting into the diagram or its labels.
 * 5. Trims excess blank whitespace and adds back uniform comfortable padding (~2.5%).
 */
export function refineDiagramCropBox(
  img: GrayscaleImage,
  rawBox: StudyDiagramBox,
  options?: RefineDiagramOptions
): StudyDiagramBox {
  const { width, height, luma } = img;
  if (width < 16 || height < 16) return rawBox;

  const safetyMargin = options?.safetyMargin ?? 0.05;
  const finalPadding = options?.finalPadding ?? 0.025;
  const maxEdgeExpansion = options?.maxEdgeExpansion ?? 0.2;

  const threshold = computeInkThreshold(img);
  const safe = detectSafeContentBounds(img, threshold);

  // Clamp raw AI box
  const aiX = Math.max(0, Math.min(0.95, Number(rawBox.x) || 0));
  const aiY = Math.max(0, Math.min(0.95, Number(rawBox.y) || 0));
  const aiW = Math.max(0.05, Math.min(1 - aiX, Number(rawBox.width) || 0.5));
  const aiH = Math.max(0.05, Math.min(1 - aiY, Number(rawBox.height) || 0.25));

  // Step 1 & 2: Expand by safety margin, clamped to safe bounds (excluding spiral/border)
  let x0 = Math.max(safe.minX, Math.floor((aiX - safetyMargin) * width));
  let y0 = Math.max(safe.minY, Math.floor((aiY - safetyMargin) * height));
  let x1 = Math.min(safe.maxX, Math.ceil((aiX + aiW + safetyMargin) * width));
  let y1 = Math.min(safe.maxY, Math.ceil((aiY + aiH + safetyMargin) * height));

  if (x1 <= x0 + 8 || y1 <= y0 + 8) {
    return { x: aiX, y: aiY, width: aiW, height: aiH };
  }

  // Step 3: Edge-ink expansion — if dark ink touches any crop border, expand step-by-step
  const stepX = Math.max(3, Math.round(width * 0.015));
  const stepY = Math.max(3, Math.round(height * 0.015));
  const maxAddX = Math.round(width * maxEdgeExpansion);
  const maxAddY = Math.round(height * maxEdgeExpansion);
  const bandPx = 2;

  const edgeHasInk = (side: "left" | "right" | "top" | "bottom"): boolean => {
    let dark = 0;
    // Include a small horizontal lookahead so vertex labels (A, B, P1...) sitting a few pixels
    // past a line endpoint are captured and never clipped.
    const lookX = Math.max(4, Math.round(width * 0.018));
    if (side === "left" || side === "right") {
      const startX =
        side === "left" ? Math.max(safe.minX, x0 - lookX) : Math.max(x0, x1 - bandPx);
      const endX =
        side === "left" ? Math.min(x1, x0 + bandPx) : Math.min(safe.maxX, x1 + lookX);
      for (let y = y0; y <= y1; y++) {
        const rowOff = y * width;
        for (let x = startX; x <= endX; x++) {
          if (luma[rowOff + x] < threshold) {
            dark++;
            if (dark >= 2) return true;
          }
        }
      }
    } else {
      const startY = side === "top" ? y0 : Math.max(y0, y1 - bandPx);
      const endY = side === "top" ? Math.min(y1, y0 + bandPx) : y1;
      for (let y = startY; y <= endY; y++) {
        const rowOff = y * width;
        for (let x = x0; x <= x1; x++) {
          if (luma[rowOff + x] < threshold) {
            dark++;
            if (dark >= 2) return true;
          }
        }
      }
    }
    return false;
  };

  let addedLeft = 0;
  let addedRight = 0;
  let addedTop = 0;
  let addedBottom = 0;

  for (let iter = 0; iter < 16; iter++) {
    let expandedAny = false;
    if (addedLeft < maxAddX && x0 > safe.minX && edgeHasInk("left")) {
      const next = Math.max(safe.minX, x0 - stepX);
      addedLeft += x0 - next;
      x0 = next;
      expandedAny = true;
    }
    if (addedRight < maxAddX && x1 < safe.maxX && edgeHasInk("right")) {
      const next = Math.min(safe.maxX, x1 + stepX);
      addedRight += next - x1;
      x1 = next;
      expandedAny = true;
    }
    if (addedTop < maxAddY && y0 > safe.minY && edgeHasInk("top")) {
      const next = Math.max(safe.minY, y0 - stepY);
      addedTop += y0 - next;
      y0 = next;
      expandedAny = true;
    }
    if (addedBottom < maxAddY && y1 < safe.maxY && edgeHasInk("bottom")) {
      const next = Math.min(safe.maxY, y1 + stepY);
      addedBottom += next - y1;
      y1 = next;
      expandedAny = true;
    }
    if (!expandedAny) break;
  }

  // Step 4: Connected-component analysis to drop stray horizontal prose text bands
  // separated by a clear horizontal whitespace gap from the main diagram.
  const components = findInkComponents(img, threshold, x0, y0, x1, y1);
  if (components.length === 0) {
    return {
      x: x0 / width,
      y: y0 / height,
      width: Math.max(0.05, (x1 - x0) / width),
      height: Math.max(0.05, (y1 - y0) / height),
    };
  }

  // Build row ink profile from components to find clear horizontal whitespace gaps
  const cropH = y1 - y0 + 1;
  const rowHasComp = new Uint8Array(cropH);
  for (const c of components) {
    for (let y = c.minY; y <= c.maxY; y++) {
      rowHasComp[y - y0] = 1;
    }
  }

  // Group into vertical bands separated by blank gaps >= minGapPx
  const minGapPx = Math.max(6, Math.round(height * 0.02));
  interface VerticalBand {
    minY: number;
    maxY: number;
    comps: ComponentStats[];
    maxCompSpan: number;
    maxCompHeight: number;
    totalInk: number;
  }
  const bands: VerticalBand[] = [];
  let inBand = false;
  let bandStart = 0;
  let blankRun = 0;

  for (let ly = 0; ly < cropH; ly++) {
    if (rowHasComp[ly]) {
      if (!inBand) {
        inBand = true;
        bandStart = ly;
      }
      blankRun = 0;
    } else if (inBand) {
      blankRun++;
      if (blankRun >= minGapPx) {
        const bEnd = ly - blankRun;
        bands.push({
          minY: y0 + bandStart,
          maxY: y0 + bEnd,
          comps: [],
          maxCompSpan: 0,
          maxCompHeight: 0,
          totalInk: 0,
        });
        inBand = false;
        blankRun = 0;
      }
    }
  }
  if (inBand) {
    let bEnd = cropH - 1;
    while (bEnd > bandStart && !rowHasComp[bEnd]) bEnd--;
    bands.push({
      minY: y0 + bandStart,
      maxY: y0 + bEnd,
      comps: [],
      maxCompSpan: 0,
      maxCompHeight: 0,
      totalInk: 0,
    });
  }

  for (const c of components) {
    const cy = (c.minY + c.maxY) * 0.5;
    for (const b of bands) {
      if (cy >= b.minY && cy <= b.maxY) {
        b.comps.push(c);
        const span = Math.max(c.maxX - c.minX + 1, c.maxY - c.minY + 1);
        const ch = c.maxY - c.minY + 1;
        if (span > b.maxCompSpan) b.maxCompSpan = span;
        if (ch > b.maxCompHeight) b.maxCompHeight = ch;
        b.totalInk += c.pixelCount;
        break;
      }
    }
  }

  // Pick the primary diagram band: highest geometric complexity (maxCompSpan * 2 + totalInk)
  let keptComponents = components;
  if (bands.length > 1) {
    let primaryIdx = 0;
    let bestScore = -1;
    for (let i = 0; i < bands.length; i++) {
      const b = bands[i];
      const score = b.maxCompSpan * b.maxCompSpan + b.totalInk * 2;
      if (score > bestScore) {
        bestScore = score;
        primaryIdx = i;
      }
    }
    const primaryBand = bands[primaryIdx];
    const textMaxCompH = Math.max(12, Math.round(height * 0.042));
    const textMaxCompSpan = Math.max(24, Math.round(width * 0.14));

    const keptBands = bands.filter((b, idx) => {
      if (idx === primaryIdx) return true;
      // A stray prose text line band has only small word/character components (no big geometric lines)
      // and sits outside the primary diagram band separated by a blank gap
      const looksLikeTextLineOnly =
        b.maxCompHeight <= textMaxCompH &&
        b.maxCompSpan <= textMaxCompSpan &&
        b.maxCompSpan < primaryBand.maxCompSpan * 0.45;
      return !looksLikeTextLineOnly;
    });

    const filtered = keptBands.flatMap((b) => b.comps);
    if (filtered.length > 0) {
      keptComponents = filtered;
    }
  }

  // Step 5: Trim excess blank whitespace to exact ink bounds of kept components
  let inkMinX = x1;
  let inkMaxX = x0;
  let inkMinY = y1;
  let inkMaxY = y0;
  for (const c of keptComponents) {
    if (c.minX < inkMinX) inkMinX = c.minX;
    if (c.maxX > inkMaxX) inkMaxX = c.maxX;
    if (c.minY < inkMinY) inkMinY = c.minY;
    if (c.maxY > inkMaxY) inkMaxY = c.maxY;
  }

  // Add back uniform comfortable padding (~2.5% of page dimensions), clamped to safe bounds
  const padX = Math.max(4, Math.round(width * finalPadding));
  const padY = Math.max(4, Math.round(height * finalPadding));

  const finalX0 = Math.max(safe.minX, inkMinX - padX);
  const finalY0 = Math.max(safe.minY, inkMinY - padY);
  const finalX1 = Math.min(safe.maxX, inkMaxX + padX);
  const finalY1 = Math.min(safe.maxY, inkMaxY + padY);

  const normX = Math.max(0, Math.min(0.95, finalX0 / width));
  const normY = Math.max(0, Math.min(0.95, finalY0 / height));
  const normW = Math.max(0.05, Math.min(1 - normX, (finalX1 - finalX0 + 1) / width));
  const normH = Math.max(0.05, Math.min(1 - normY, (finalY1 - finalY0 + 1) / height));

  return {
    x: Number(normX.toFixed(4)),
    y: Number(normY.toFixed(4)),
    width: Number(normW.toFixed(4)),
    height: Number(normH.toFixed(4)),
  };
}
