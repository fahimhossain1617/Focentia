/**
 * Deterministic Typed Page Layout Fit Logic (Problem 4).
 * Pure functions — zero DOM dependency — fully unit-testable.
 *
 * All measurements are relative to card width W so the page looks identical
 * across phones (360px), tablets, and desktop screens.
 */

export const A4_ASPECT_RATIO = 1.4142; // 1 : sqrt(2)
export const MARGIN_X_RATIO = 0.0667; // ~24px at 360px (22-26px spec)
export const MARGIN_Y_RATIO = 0.0667; // ~24px at 360px
export const BASE_FONT_RATIO = 0.0375; // 13.5px at 360px (13-14px body spec)
export const MIN_FONT_RATIO = 0.03333; // 12px at 360px (lowest dense-content floor)
export const SHRINK_STEP = 0.03; // 3% per step
export const BASE_LINE_HEIGHT = 1.6; // 1.6 EN (1.75 BN handled via CSS var)
export const MIN_LINE_HEIGHT = 1.45;
export const MIN_GAP_SCALE = 0.85;

export interface TypedLayoutTokens {
  cardWidth: number;
  cardMinHeight: number;
  marginX: number;
  marginY: number;
  innerWidth: number;
  innerHeight: number;
  baseFontPx: number;
  minFontPx: number;
}

export interface TypedFitStep {
  fontScale: number; // 1.0 down to 0.75 in 3% steps
  fontSizePx: number;
  lineHeight: number;
  gapScale: number; // 1.0 down to 0.85
}

export interface TypedFitResult extends TypedFitStep {
  fitsInCard: boolean;
  /** True when content still overflows at minimum font size -> card grows taller, NEVER clips. */
  shouldGrowCard: boolean;
  measuredHeight: number;
}

export function computeLayoutTokens(cardWidth: number): TypedLayoutTokens {
  const W = Math.max(120, cardWidth);
  const cardMinHeight = W * A4_ASPECT_RATIO;
  const marginX = W * MARGIN_X_RATIO;
  const marginY = W * MARGIN_Y_RATIO;
  return {
    cardWidth: W,
    cardMinHeight,
    marginX,
    marginY,
    innerWidth: W - marginX * 2,
    innerHeight: cardMinHeight - marginY * 2,
    baseFontPx: W * BASE_FONT_RATIO,
    minFontPx: W * MIN_FONT_RATIO,
  };
}

/**
 * Generates the exact ordered sequence of shrink steps from 100% base size down to 3.3%W floor
 * in 3% decrements, interpolating line-height (1.5 -> 1.4) and gaps (1.0 -> 0.85).
 */
export function buildFitSteps(cardWidth: number): TypedFitStep[] {
  const tokens = computeLayoutTokens(cardWidth);
  const minScale = Number((MIN_FONT_RATIO / BASE_FONT_RATIO).toFixed(4)); // 0.75
  const steps: TypedFitStep[] = [];

  for (let i = 0; ; i++) {
    const rawScale = Number((1 - i * SHRINK_STEP).toFixed(4));
    const fontScale = Math.max(minScale, rawScale);
    const progress = (1 - fontScale) / (1 - minScale); // 0 at base, 1 at min
    const lineHeight = Number(
      (BASE_LINE_HEIGHT - progress * (BASE_LINE_HEIGHT - MIN_LINE_HEIGHT)).toFixed(3)
    );
    const gapScale = Number((1 - progress * (1 - MIN_GAP_SCALE)).toFixed(3));
    steps.push({
      fontScale,
      fontSizePx: Number((tokens.baseFontPx * fontScale).toFixed(2)),
      lineHeight,
      gapScale,
    });
    if (fontScale <= minScale) break;
  }

  return steps;
}

/**
 * Deterministic fit solver:
 * 1. Measures at base size (4.4% W). If it fits -> keeps base size (NEVER enlarges).
 * 2. If it overflows -> steps down by 3% until it fits or reaches minimum (3.3% W).
 * 3. If it still overflows at minimum -> returns minimum step with shouldGrowCard: true (NEVER clips).
 */
export function solveTypedPageFit(
  cardWidth: number,
  measureHeightAtStep: (step: TypedFitStep) => number
): TypedFitResult {
  const tokens = computeLayoutTokens(cardWidth);
  const steps = buildFitSteps(cardWidth);

  let lastMeasured = 0;
  for (const step of steps) {
    lastMeasured = measureHeightAtStep(step);
    if (lastMeasured <= tokens.innerHeight + 0.5) {
      return {
        ...step,
        fitsInCard: true,
        shouldGrowCard: false,
        measuredHeight: lastMeasured,
      };
    }
  }

  const minStep = steps[steps.length - 1];
  return {
    ...minStep,
    fitsInCard: false,
    shouldGrowCard: true,
    measuredHeight: lastMeasured,
  };
}

/**
 * Wide equation fit decision (Section 4.3 item 5):
 * - Fits cleanly -> scale 1
 * - Slightly wider -> scale down to at most 80%
 * - Still wider -> scale 0.8 and break at top-level (=, +, -)
 */
export function computeWideEquationFit(
  eqWidth: number,
  innerWidth: number
): { scale: number; shouldBreak: boolean } {
  if (innerWidth <= 0 || eqWidth <= innerWidth) {
    return { scale: 1, shouldBreak: false };
  }
  const ratio = innerWidth / eqWidth;
  if (ratio >= 0.8) {
    return { scale: Number(ratio.toFixed(3)), shouldBreak: false };
  }
  return { scale: 0.8, shouldBreak: true };
}

/**
 * Splits a bare LaTeX expression at top-level relation/operator signs (=, +, -)
 * outside braces {} and \left...\right groups for continuation-line wrapping.
 */
export function splitLatexAtTopLevelOperators(latex: string): string[] {
  const s = (latex || "").trim();
  if (!s) return [];
  const parts: string[] = [];
  let depth = 0;
  let lastCut = 0;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && i + 1 < s.length) {
      // Skip escaped command name
      i++;
      while (i < s.length && /[a-zA-Z]/.test(s[i])) i++;
      i--;
      continue;
    }
    if (ch === "{" || ch === "(" || ch === "[") {
      depth++;
    } else if (ch === "}" || ch === ")" || ch === "]") {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && i > lastCut + 12 && (ch === "=" || ch === "+" || ch === "-")) {
      const segment = s.slice(lastCut, i).trim();
      if (segment) {
        parts.push(segment);
        lastCut = i;
      }
    }
  }

  const tail = s.slice(lastCut).trim();
  if (tail) parts.push(tail);
  return parts.length > 0 ? parts : [s];
}

/**
 * Side-note placement rule (Section 4.3 item 6):
 * Short margin note (< 40 chars) may sit beside the preceding line if that line is < 55% wide.
 */
export function canPlaceMarginNoteBeside(
  noteCharLength: number,
  precedingLineCharLength: number
): boolean {
  return noteCharLength > 0 && noteCharLength <= 40 && precedingLineCharLength > 0 && precedingLineCharLength <= 32;
}
