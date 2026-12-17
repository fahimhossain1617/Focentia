export const TYPED_BASE_FONT_PX = 21;
export const MIN_TYPED_FONT_SCALE = 0.85;
export const MAX_TYPED_FONT_SCALE = 1.38;

export interface AdaptiveFontFitResult {
  fontScale: number;
  overflowsAtMin: boolean;
  measuredHeight: number;
}

/**
 * Pure binary-search fit-to-page solver for typed page font scaling.
 * - For short pages, scales text up toward `maxScale` so the page feels balanced and comfortable.
 * - For dense pages, scales text down toward `minScale` until it fits `targetHeight`.
 * - Never shrinks below `minScale`; if content still exceeds `targetHeight`, sets `overflowsAtMin = true`
 *   so the sheet can grow taller naturally instead of making text tiny.
 */
export function computeAdaptiveFontScale(params: {
  targetHeight: number;
  measureHeight: (fontScale: number) => number;
  minScale?: number;
  maxScale?: number;
  iterations?: number;
}): AdaptiveFontFitResult {
  const minScale = params.minScale ?? MIN_TYPED_FONT_SCALE;
  const maxScale = params.maxScale ?? MAX_TYPED_FONT_SCALE;
  const iterations = params.iterations ?? 8;
  const target = Math.max(100, params.targetHeight);

  // Fast path 1: short content fits comfortably at maxScale
  const heightAtMax = params.measureHeight(maxScale);
  if (heightAtMax <= target) {
    return {
      fontScale: Number(maxScale.toFixed(3)),
      overflowsAtMin: false,
      measuredHeight: heightAtMax,
    };
  }

  // Fast path 2: very long content still overflows at minScale — do NOT shrink below minScale
  const heightAtMin = params.measureHeight(minScale);
  if (heightAtMin > target) {
    return {
      fontScale: Number(minScale.toFixed(3)),
      overflowsAtMin: true,
      measuredHeight: heightAtMin,
    };
  }

  // Binary search the largest fontScale in [minScale, maxScale] whose height <= target
  let lo = minScale;
  let hi = maxScale;
  let bestScale = minScale;
  let bestHeight = heightAtMin;

  for (let i = 0; i < iterations; i++) {
    const mid = (lo + hi) * 0.5;
    const h = params.measureHeight(mid);
    if (h <= target) {
      bestScale = mid;
      bestHeight = h;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return {
    fontScale: Number(bestScale.toFixed(3)),
    overflowsAtMin: false,
    measuredHeight: bestHeight,
  };
}
