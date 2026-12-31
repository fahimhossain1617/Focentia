export type SilkWaveBreakpoint = 'phone' | 'tablet' | 'laptop';

export interface SilkWaveComposition {
  breakpoint: SilkWaveBreakpoint;
  /** Aspect-corrected center anchor for the ribbon sweep in normalized [0..1] viewport space */
  anchorX: number;
  anchorY: number;
  /** Isotropic scale factor so the ribbon never stretches across aspect ratios */
  scale: number;
  /** Rotation in radians aligning the sweep from upper-right downward toward the left */
  angleRad: number;
  /** Overall opacity multiplier keeping text legibility effortless */
  intensity: number;
  /** Normalized viewport height from top edge kept completely clean for clock/status bar */
  statusBarSafeNorm: number;
  /** Normalized ramp distance below status bar where the ribbon softly fades in */
  topFadeRangeNorm: number;
}

/**
 * Pure responsive composition calculator for Focentia's static silk wave background.
 * Recomposes cleanly for phone, tablet, and laptop viewports without stretching.
 */
export function computeSilkWaveComposition(
  width: number,
  height: number
): SilkWaveComposition {
  const safeW = Math.max(280, Number.isFinite(width) ? width : 390);
  const safeH = Math.max(320, Number.isFinite(height) ? height : 844);

  // Keep the top clock & status bar area completely clean (~56px on phone, ~48px on tablet/laptop)
  const statusBarPx = safeW < 640 ? 58 : 48;
  const fadePx = safeW < 640 ? 78 : 88;
  const statusBarSafeNorm = Math.min(0.18, statusBarPx / safeH);
  const topFadeRangeNorm = Math.min(0.22, fadePx / safeH);

  if (safeW < 640) {
    return {
      breakpoint: 'phone',
      anchorX: 0.68,
      anchorY: 0.42,
      scale: 1.12,
      angleRad: 0.96,
      intensity: 0.94,
      statusBarSafeNorm,
      topFadeRangeNorm,
    };
  }

  if (safeW < 1024) {
    return {
      breakpoint: 'tablet',
      anchorX: 0.72,
      anchorY: 0.42,
      scale: 1.22,
      angleRad: 0.76,
      intensity: 0.92,
      statusBarSafeNorm,
      topFadeRangeNorm,
    };
  }

  return {
    breakpoint: 'laptop',
    anchorX: 0.70,
    anchorY: 0.44,
    scale: 1.28,
    angleRad: 0.62,
    intensity: 0.92,
    statusBarSafeNorm,
    topFadeRangeNorm,
  };
}

/**
 * Formats the welcome heading after a successful login.
 * Returns "Welcome back, {name}" when a name is known, or "Welcome back" otherwise.
 */
export function formatWelcomeHeading(rawName: string | null | undefined): string {
  const cleaned = (rawName ?? '').trim();
  return cleaned.length > 0 ? `Welcome back, ${cleaned}` : 'Welcome back';
}
