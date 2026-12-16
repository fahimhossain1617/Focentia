import type { StudyDiagramBox } from "./types";

export const DEFAULT_CROP_RECT: StudyDiagramBox = {
  x: 0.04,
  y: 0.04,
  width: 0.92,
  height: 0.92,
};

export const FULL_CROP_RECT: StudyDiagramBox = {
  x: 0,
  y: 0,
  width: 1,
  height: 1,
};

export const MIN_CROP_SIZE = 0.12;

export type CropHandle =
  | "move"
  | "n"
  | "s"
  | "e"
  | "w"
  | "nw"
  | "ne"
  | "sw"
  | "se";

/**
 * Clamps a normalized crop box strictly inside [0, 1] x [0, 1]
 * while enforcing minimum width and height.
 */
export function clampCropRect(box: StudyDiagramBox): StudyDiagramBox {
  const minS = MIN_CROP_SIZE;
  let x = Number.isFinite(box.x) ? box.x : 0;
  let y = Number.isFinite(box.y) ? box.y : 0;
  let w = Number.isFinite(box.width) ? box.width : 1;
  let h = Number.isFinite(box.height) ? box.height : 1;

  w = Math.max(minS, Math.min(1, w));
  h = Math.max(minS, Math.min(1, h));
  x = Math.max(0, Math.min(1 - w, x));
  y = Math.max(0, Math.min(1 - h, y));

  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    width: Number(w.toFixed(4)),
    height: Number(h.toFixed(4)),
  };
}

/**
 * Applies a normalized drag delta (dx, dy in 0..1 of image size) to a crop frame handle.
 */
export function applyCropHandleDrag(
  startBox: StudyDiagramBox,
  handle: CropHandle,
  dx: number,
  dy: number
): StudyDiagramBox {
  const minS = MIN_CROP_SIZE;
  let left = startBox.x;
  let top = startBox.y;
  let right = startBox.x + startBox.width;
  let bottom = startBox.y + startBox.height;

  if (handle === "move") {
    const clampedX = Math.max(0, Math.min(1 - startBox.width, left + dx));
    const clampedY = Math.max(0, Math.min(1 - startBox.height, top + dy));
    return clampCropRect({
      x: clampedX,
      y: clampedY,
      width: startBox.width,
      height: startBox.height,
    });
  }

  if (handle.includes("w")) {
    left = Math.max(0, Math.min(right - minS, left + dx));
  }
  if (handle.includes("e")) {
    right = Math.min(1, Math.max(left + minS, right + dx));
  }
  if (handle.includes("n")) {
    top = Math.max(0, Math.min(bottom - minS, top + dy));
  }
  if (handle.includes("s")) {
    bottom = Math.min(1, Math.max(top + minS, bottom + dy));
  }

  return clampCropRect({
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  });
}

/**
 * Returns true if the crop box is effectively the full image (no meaningful crop).
 */
export function isFullCropRect(box?: StudyDiagramBox | null): boolean {
  if (!box) return true;
  return (
    box.x <= 0.005 &&
    box.y <= 0.005 &&
    box.width >= 0.99 &&
    box.height >= 0.99
  );
}
