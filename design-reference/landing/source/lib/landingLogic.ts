export type Theme = 'light' | 'dark';

export function resolveTheme(stored: string | null | undefined): Theme {
  return stored === 'dark' ? 'dark' : 'light';
}

export function computeMagneticOffset(
  pointerX: number,
  pointerY: number,
  rect: { left: number; top: number; width: number; height: number },
  maxPullPx = 5,
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  const relX = ((pointerX - rect.left) / rect.width - 0.5) * 2;
  const relY = ((pointerY - rect.top) / rect.height - 0.5) * 2;
  const clampedX = Math.max(-1, Math.min(1, relX));
  const clampedY = Math.max(-1, Math.min(1, relY));
  return {
    x: Number((clampedX * maxPullPx).toFixed(2)),
    y: Number((clampedY * maxPullPx).toFixed(2)),
  };
}

export function shouldShowShaVerify(sha256: string | null | undefined): boolean {
  if (!sha256) return false;
  const trimmed = sha256.trim();
  return trimmed.length > 0 && !trimmed.startsWith('PASTE');
}

export function computeTimelineProgress(
  rectTop: number,
  rectHeight: number,
  viewportHeight: number,
): number {
  if (rectHeight <= 0 || viewportHeight <= 0) return 0;
  const anchorY = viewportHeight * 0.68;
  const raw = (anchorY - rectTop) / rectHeight;
  return Math.max(0, Math.min(1, Number(raw.toFixed(4))));
}

export function computeSegmentProgress(
  totalProgress: number,
  segmentIndex: number,
  segmentCount: number,
): number {
  if (segmentCount <= 0) return 0;
  const clamped = Math.max(0, Math.min(1, totalProgress));
  const raw = clamped * segmentCount - segmentIndex;
  return Math.max(0, Math.min(1, Number(raw.toFixed(4))));
}

export function getLogoSrc(theme: Theme): string {
  return theme === 'dark' ? '/logo-white.png' : '/logo-navy.png';
}
