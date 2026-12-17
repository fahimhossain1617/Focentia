/**
 * Pure RGBA Clean Document Pipeline (Problem 2).
 * Zero DOM dependencies — runs identically in Browser Canvas, OffscreenCanvas/Worker, and Node unit tests.
 *
 * Stages:
 * 1. Trim dark outer margins / black bars (mean luma < 25 contiguous from border) + conservative spiral strip crop
 * 2. Illumination flattening (1/8 size copy -> morphological closing + heavy blur -> bilinear upscale -> divide)
 * 3. Levels (1.5% black point, 93% white point, gentle S-curve -> ink near #111-#222, paper >= 252)
 * 4. Bleed-through removal (smoothstep knee 190..222 pushes ghost text to pure white 255)
 * 5. Color-preserving handling (neutral ink -> crisp dark neutral; pink/magenta/yellow highlighter -> keep hue, <=15% sat boost)
 * 6. Paper-only light denoise + 1px unsharp mask (amount 0.5)
 */

export interface CleanDocumentInput {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface CleanDocumentOutput {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  cropApplied: { left: number; top: number; right: number; bottom: number };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Stage 1: Detect contiguous dark outer margins/black bars (mean luma < 25)
 * plus conservative notebook spiral / binding-hole strip along left or right edge (<8% width).
 */
export function detectTrimBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { left: number; top: number; right: number; bottom: number } {
  const maxBorderX = Math.floor(width * 0.25);
  const maxBorderY = Math.floor(height * 0.25);

  const colMeanLuma = (x: number): number => {
    let sum = 0;
    let count = 0;
    const step = Math.max(1, Math.floor(height / 180));
    for (let y = 0; y < height; y += step) {
      const idx = (y * width + x) * 4;
      sum += 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
      count++;
    }
    return count > 0 ? sum / count : 255;
  };

  const rowMeanLuma = (y: number): number => {
    let sum = 0;
    let count = 0;
    const step = Math.max(1, Math.floor(width / 180));
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      sum += 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
      count++;
    }
    return count > 0 ? sum / count : 255;
  };

  let left = 0;
  while (left < maxBorderX && colMeanLuma(left) < 25) left++;
  let right = 0;
  while (right < maxBorderX && colMeanLuma(width - 1 - right) < 25) right++;
  let top = 0;
  while (top < maxBorderY && rowMeanLuma(top) < 25) top++;
  let bottom = 0;
  while (bottom < maxBorderY && rowMeanLuma(height - 1 - bottom) < 25) bottom++;

  // Add 1.5% safety inset only on edges where a dark bar was actually detected
  const insetX = Math.round(width * 0.015);
  const insetY = Math.round(height * 0.015);
  if (left > 0) left = Math.min(maxBorderX, left + insetX);
  if (right > 0) right = Math.min(maxBorderX, right + insetX);
  if (top > 0) top = Math.min(maxBorderY, top + insetY);
  if (bottom > 0) bottom = Math.min(maxBorderY, bottom + insetY);

  // Conservative spiral-binding detector on left & right (<8% width):
  // Looks for repeated dark vertical blobs along the edge followed by a clean paper gap.
  const detectSpiralEdge = (fromLeft: boolean, startOffset: number): number => {
    const maxSpiral = Math.floor(width * 0.075);
    let lastDarkCol = -1;
    let cleanRun = 0;
    let darkBlobCols = 0;

    for (let step = 0; step < maxSpiral; step++) {
      const x = fromLeft ? startOffset + step : width - 1 - startOffset - step;
      if (x < 0 || x >= width) break;
      let darkTransitions = 0;
      let prevDark = false;
      let darkPixels = 0;
      let total = 0;
      for (let y = top; y < height - bottom; y += 2) {
        const idx = (y * width + x) * 4;
        const luma = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
        const isDark = luma < 85;
        if (isDark) darkPixels++;
        if (isDark && !prevDark) darkTransitions++;
        prevDark = isDark;
        total++;
      }
      const darkRatio = total > 0 ? darkPixels / total : 0;
      // Spiral rings create >= 8 periodic dark blobs along the vertical edge
      if (darkTransitions >= 8 && darkRatio > 0.08 && darkRatio < 0.72) {
        darkBlobCols++;
        lastDarkCol = step;
        cleanRun = 0;
      } else if (darkRatio < 0.03) {
        cleanRun++;
        if (darkBlobCols >= 3 && cleanRun >= 4) {
          return lastDarkCol + 3;
        }
      } else {
        // Likely real handwriting — abort conservatively so we never cut text
        if (darkBlobCols < 3) return 0;
        break;
      }
    }
    return darkBlobCols >= 3 && cleanRun >= 2 ? lastDarkCol + 2 : 0;
  };

  left += detectSpiralEdge(true, left);
  right += detectSpiralEdge(false, right);

  // Guarantee valid non-empty crop
  if (width - left - right < 32) {
    left = 0;
    right = 0;
  }
  if (height - top - bottom < 32) {
    top = 0;
    bottom = 0;
  }

  return { left, top, right, bottom };
}

function cropRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bounds: { left: number; top: number; right: number; bottom: number }
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const newW = width - bounds.left - bounds.right;
  const newH = height - bounds.top - bounds.bottom;
  if (bounds.left === 0 && bounds.top === 0 && bounds.right === 0 && bounds.bottom === 0) {
    return { rgba: new Uint8ClampedArray(rgba), width, height };
  }
  const out = new Uint8ClampedArray(newW * newH * 4);
  for (let y = 0; y < newH; y++) {
    const srcRowStart = ((y + bounds.top) * width + bounds.left) * 4;
    const dstRowStart = y * newW * 4;
    out.set(rgba.subarray(srcRowStart, srcRowStart + newW * 4), dstRowStart);
  }
  return { rgba: out, width: newW, height: newH };
}

function boxBlurFloat(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, radius);
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let count = 0;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      for (let k = x0; k <= x1; k++) {
        sum += src[row + k];
        count++;
      }
      tmp[row + x] = sum / count;
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let sum = 0;
      let count = 0;
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(h - 1, y + r);
      for (let k = y0; k <= y1; k++) {
        sum += tmp[k * w + x];
        count++;
      }
      dst[y * w + x] = sum / count;
    }
  }
  return dst;
}

function dilateFloat3x3(src: Float32Array, w: number, h: number): Float32Array {
  const dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let maxVal = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = Math.min(h - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.min(w - 1, Math.max(0, x + dx));
          const v = src[ny * w + nx];
          if (v > maxVal) maxVal = v;
        }
      }
      dst[y * w + x] = maxVal;
    }
  }
  return dst;
}

/**
 * Full Clean Document pipeline on raw RGBA pixel data.
 */
export function runCleanDocumentPipeline(input: CleanDocumentInput): CleanDocumentOutput {
  const cropBounds = detectTrimBounds(input.rgba, input.width, input.height);
  const { rgba, width, height } = cropRgba(input.rgba, input.width, input.height, cropBounds);
  const totalPixels = width * height;

  // Stage 2: Illumination flattening (1/8 size copy -> morphological closing + heavy blur -> bilinear upscale -> divide)
  const lum = new Float32Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    lum[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }

  const sw = Math.max(16, Math.round(width / 8));
  const sh = Math.max(16, Math.round(height / 8));
  const smallLum = new Float32Array(sw * sh);
  const scaleX = width / sw;
  const scaleY = height / sh;

  for (let sy = 0; sy < sh; sy++) {
    const y0 = Math.floor(sy * scaleY);
    const y1 = Math.min(height, Math.max(y0 + 1, Math.floor((sy + 1) * scaleY)));
    for (let sx = 0; sx < sw; sx++) {
      const x0 = Math.floor(sx * scaleX);
      const x1 = Math.min(width, Math.max(x0 + 1, Math.floor((sx + 1) * scaleX)));
      let maxL = 0;
      // Use upper-envelope sampling so dark ink strokes don't pull down local paper background
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const v = lum[y * width + x];
          if (v > maxL) maxL = v;
        }
      }
      smallLum[sy * sw + sx] = maxL;
    }
  }

  // Morphological closing (dilation) + two-pass blur (kernel ~3.5% of long edge in small space)
  const dilated = dilateFloat3x3(smallLum, sw, sh);
  const blurRadius = Math.max(2, Math.round((Math.max(width, height) * 0.035) / 8));
  const bgSmall = boxBlurFloat(boxBlurFloat(dilated, sw, sh, blurRadius), sw, sh, blurRadius);

  // Bilinearly upscale background and compute flattened luminance L2
  const l2 = new Float32Array(totalPixels);
  const hist = new Uint32Array(256);

  for (let y = 0; y < height; y++) {
    const fy = (y / Math.max(1, height - 1)) * (sh - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const wy = fy - y0;

    for (let x = 0; x < width; x++) {
      const fx = (x / Math.max(1, width - 1)) * (sw - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const wx = fx - x0;

      const b00 = bgSmall[y0 * sw + x0];
      const b10 = bgSmall[y0 * sw + x1];
      const b01 = bgSmall[y1 * sw + x0];
      const b11 = bgSmall[y1 * sw + x1];
      const bg = (b00 * (1 - wx) + b10 * wx) * (1 - wy) + (b01 * (1 - wx) + b11 * wx) * wy;

      const idx = y * width + x;
      const flattened = Math.min(255, Math.max(0, (lum[idx] / Math.max(20, bg)) * 255));
      l2[idx] = flattened;
      hist[Math.min(255, Math.round(flattened))]++;
    }
  }

  // Stage 3: Levels percentiles (black point ~1.5%, white point ~93%)
  const lowTarget = Math.floor(totalPixels * 0.015);
  const highTarget = Math.floor(totalPixels * 0.93);
  let acc = 0;
  let blackPt = 25;
  let whitePt = 235;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= lowTarget) {
      blackPt = i;
      break;
    }
  }
  acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= highTarget) {
      whitePt = i;
      break;
    }
  }

  // Guard against mostly-blank pages where 1.5% is still paper
  blackPt = Math.min(blackPt, 110);
  whitePt = Math.max(whitePt, Math.min(242, blackPt + 70));
  const levelSpan = Math.max(30, whitePt - blackPt);

  // Stage 4 & 5: Bleed-through removal + Color-preserving ink & white-paper output
  const out = new Uint8ClampedArray(rgba.length);
  const isPaperMask = new Uint8Array(totalPixels);

  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    const r0 = rgba[p];
    const g0 = rgba[p + 1];
    const b0 = rgba[p + 2];
    const lFlat = l2[i];

    // Normalized levels + gentle S-curve
    const tRaw = Math.max(0, Math.min(1, (lFlat - blackPt) / levelSpan));
    const sCurved = tRaw * tRaw * (3 - 2 * tRaw);
    let targetL = 18 + sCurved * (255 - 18); // Dark ink reaches ~#12..#22, paper reaches 255

    // Bleed-through soft knee (190..222 -> smoothly push faint ghost text to 255)
    const knee = smoothstep(190, 222, lFlat);
    targetL = targetL * (1 - knee) + 255 * knee;

    // Color detection: preserve pink/magenta pen, yellow highlighter, colored annotations
    const maxC = Math.max(r0, g0, b0);
    const minC = Math.min(r0, g0, b0);
    const chroma = maxC - minC;
    const sat = maxC > 0 ? chroma / maxC : 0;

    // Yellow highlighter has high brightness AND distinct chroma (r,g high, b lower)
    const isYellowHighlight =
      r0 > 150 && g0 > 140 && b0 < Math.min(r0, g0) - 24 && sat > 0.16;
    const isColoredInk = !isYellowHighlight && chroma > 24 && sat > 0.18 && lFlat < 232;

    if (isYellowHighlight) {
      // Keep clean light yellow on white — never gray, never neon
      const avg = (r0 + g0 + b0) / 3;
      const satBoost = 1.12;
      const hr = clampByte(255 - (255 - (avg + (r0 - avg) * satBoost)) * 0.55);
      const hg = clampByte(255 - (255 - (avg + (g0 - avg) * satBoost)) * 0.52);
      const hb = clampByte(Math.min(220, 255 - (255 - (avg + (b0 - avg) * satBoost)) * 0.72));
      out[p] = hr;
      out[p + 1] = hg;
      out[p + 2] = hb;
      out[p + 3] = 255;
    } else if (isColoredInk) {
      // Keep hue, raise saturation at most 15%, darken luminance with same ink curve
      const origL = Math.max(1, lum[i]);
      const avg = (r0 + g0 + b0) / 3;
      const satBoost = 1.14;
      const sr = avg + (r0 - avg) * satBoost;
      const sg = avg + (g0 - avg) * satBoost;
      const sb = avg + (b0 - avg) * satBoost;
      const sL = Math.max(1, 0.299 * sr + 0.587 * sg + 0.114 * sb);
      const scaleL = targetL / Math.max(origL, sL);
      out[p] = clampByte(sr * scaleL);
      out[p + 1] = clampByte(sg * scaleL);
      out[p + 2] = clampByte(sb * scaleL);
      out[p + 3] = 255;
    } else {
      // Neutral dark ink on pure white paper
      const v = targetL >= 248 ? 255 : clampByte(targetL);
      out[p] = v;
      out[p + 1] = v;
      out[p + 2] = v;
      out[p + 3] = 255;
      if (v >= 245) isPaperMask[i] = 1;
    }
  }

  // Stage 6a: Light denoise ONLY on paper areas (never blur ink)
  const denoised = new Uint8ClampedArray(out);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (!isPaperMask[idx]) continue;
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          sum += out[((y + dy) * width + (x + dx)) * 4];
        }
      }
      const avg = sum / 9;
      if (avg > 246) {
        const p = idx * 4;
        denoised[p] = 255;
        denoised[p + 1] = 255;
        denoised[p + 2] = 255;
      }
    }
  }

  // Stage 6b: Unsharp mask (radius 1px, amount 0.5) on ink regions for crisp strokes
  const finalRgba = new Uint8ClampedArray(denoised);
  const amount = 0.5;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (isPaperMask[idx]) continue;
      const p = idx * 4;
      for (let c = 0; c < 3; c++) {
        const center = denoised[p + c];
        const blur =
          (denoised[((y - 1) * width + x) * 4 + c] +
            denoised[((y + 1) * width + x) * 4 + c] +
            denoised[(y * width + (x - 1)) * 4 + c] +
            denoised[(y * width + (x + 1)) * 4 + c] +
            center * 4) /
          8;
        finalRgba[p + c] = clampByte(center + amount * (center - blur));
      }
    }
  }

  return {
    rgba: finalRgba,
    width,
    height,
    cropApplied: cropBounds,
  };
}
