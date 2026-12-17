import { runCleanDocumentPipeline } from "./scanCleanPipeline";
import type { PageAnnotation, StudyDiagramBox } from "./types";

const SCAN_MAX_DIMENSION = 2400;
const SCAN_JPEG_QUALITY = 0.85;

/**
 * Automatic outer-edge cleaning for scanned pages:
 * Cleans spiral-binding holes, dark desk edges, shadows, and neighboring-page
 * fragments along the outermost border strips without cutting into real content.
 */
function cleanOuterScanEdges(
  data: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const maxSideX = Math.max(6, Math.round(width * 0.065));
  const maxSideY = Math.max(6, Math.round(height * 0.045));

  // Detect how deep continuous dark/noisy border extends on left & right (spiral holes, desk edge)
  const detectSideTrim = (fromLeft: boolean): number => {
    let trimCols = 0;
    for (let step = 0; step < maxSideX; step++) {
      const x = fromLeft ? step : width - 1 - step;
      let darkCount = 0;
      let samples = 0;
      for (let y = 0; y < height; y += 3) {
        const idx = (y * width + x) * 4;
        const luma = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        if (luma < 205) darkCount++;
        samples++;
      }
      const darkRatio = samples > 0 ? darkCount / samples : 0;
      // If column has heavy border darkness (>14% dark pixels) or is within outermost 1.8% margin, mark for cleaning
      if (darkRatio > 0.14 || step < Math.round(width * 0.015)) {
        trimCols = step + 1;
      } else if (step > Math.round(width * 0.02)) {
        break;
      }
    }
    return trimCols;
  };

  const detectVertTrim = (fromTop: boolean): number => {
    let trimRows = 0;
    for (let step = 0; step < maxSideY; step++) {
      const y = fromTop ? step : height - 1 - step;
      let darkCount = 0;
      let samples = 0;
      for (let x = 0; x < width; x += 3) {
        const idx = (y * width + x) * 4;
        const luma = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        if (luma < 205) darkCount++;
        samples++;
      }
      const darkRatio = samples > 0 ? darkCount / samples : 0;
      if (darkRatio > 0.18 || step < Math.round(height * 0.01)) {
        trimRows = step + 1;
      } else if (step > Math.round(height * 0.015)) {
        break;
      }
    }
    return trimRows;
  };

  const leftTrim = detectSideTrim(true);
  const rightTrim = detectSideTrim(false);
  const topTrim = detectVertTrim(true);
  const bottomTrim = detectVertTrim(false);

  // Whiten detected border strips cleanly with a 4px soft feather so there is no harsh seam
  const feather = 4;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distLeft = x - leftTrim;
      const distRight = width - 1 - rightTrim - x;
      const distTop = y - topTrim;
      const distBottom = height - 1 - bottomTrim - y;
      const minDist = Math.min(distLeft, distRight, distTop, distBottom);

      if (minDist < 0) {
        const idx = (y * width + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
      } else if (minDist < feather) {
        const alpha = minDist / feather;
        const idx = (y * width + x) * 4;
        data[idx] = Math.round(data[idx] * alpha + 255 * (1 - alpha));
        data[idx + 1] = Math.round(data[idx + 1] * alpha + 255 * (1 - alpha));
        data[idx + 2] = Math.round(data[idx + 2] * alpha + 255 * (1 - alpha));
      }
    }
  }
}

/**
 * Draws normalized 0..1 page annotations onto a 2D canvas (used for PDF export).
 */
export function drawAnnotationsOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  annotations?: PageAnnotation[]
): void {
  if (!annotations || annotations.length === 0) return;

  for (const ann of annotations) {
    ctx.save();
    ctx.globalAlpha = ann.opacity ?? 1;

    if (ann.tool === "text" && ann.text) {
      const x = (ann.x ?? 0.1) * width;
      const y = (ann.y ?? 0.1) * height;
      const fontSize = Math.max(14, Math.round(width * 0.022));
      ctx.font = `600 ${fontSize}px "Noto Sans Bengali", "Inter", system-ui, sans-serif`;
      const lines = ann.text.split("\n");
      const lineHeight = fontSize * 1.35;
      const padX = Math.round(fontSize * 0.45);
      const padY = Math.round(fontSize * 0.3);
      const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);
      const boxW = maxW + padX * 2;
      const boxH = lines.length * lineHeight + padY * 2;

      ctx.fillStyle = "rgba(255, 251, 235, 0.92)";
      ctx.strokeStyle = ann.color || "#2563EB";
      ctx.lineWidth = Math.max(1.5, width * 0.002);
      ctx.beginPath();
      ctx.roundRect(x, y, boxW, boxH, Math.round(fontSize * 0.35));
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = ann.color || "#1E293B";
      ctx.textBaseline = "top";
      lines.forEach((line, i) => {
        ctx.fillText(line, x + padX, y + padY + i * lineHeight);
      });
    } else if (ann.points && ann.points.length >= 2) {
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(2, (ann.width || 0.005) * width);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (ann.tool === "highlighter") {
        ctx.globalCompositeOperation = "multiply";
      }
      ctx.beginPath();
      ctx.moveTo(ann.points[0].x * width, ann.points[0].y * height);
      for (let i = 1; i < ann.points.length; i++) {
        ctx.lineTo(ann.points[i].x * width, ann.points[i].y * height);
      }
      ctx.stroke();
    }

    ctx.restore();
  }
}

/**
 * Renders an image Blob onto a canvas with rotation and optional normalized crop applied.
 */
export async function renderCroppedRotatedCanvas(
  blob: Blob,
  rotation: 0 | 90 | 180 | 270,
  cropRect?: StudyDiagramBox | null,
  maxDimension = SCAN_MAX_DIMENSION
): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to decode image"));
      el.src = url;
    });

    const rawW = img.naturalWidth || img.width || 1200;
    const rawH = img.naturalHeight || img.height || 1600;
    const scale = Math.min(1, maxDimension / Math.max(rawW, rawH));
    const drawW = Math.max(1, Math.round(rawW * scale));
    const drawH = Math.max(1, Math.round(rawH * scale));

    const swap = rotation === 90 || rotation === 270;
    const rotCanvas = document.createElement("canvas");
    rotCanvas.width = swap ? drawH : drawW;
    rotCanvas.height = swap ? drawW : drawH;

    const rCtx = rotCanvas.getContext("2d");
    if (!rCtx) throw new Error("Canvas 2D context unavailable");

    rCtx.fillStyle = "#FFFFFF";
    rCtx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
    rCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
    rCtx.rotate((rotation * Math.PI) / 180);
    rCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

    if (!cropRect) return rotCanvas;

    const cx = Math.max(0, Math.min(0.95, cropRect.x));
    const cy = Math.max(0, Math.min(0.95, cropRect.y));
    const cw = Math.max(0.05, Math.min(1 - cx, cropRect.width));
    const ch = Math.max(0.05, Math.min(1 - cy, cropRect.height));

    const sx = Math.round(cx * rotCanvas.width);
    const sy = Math.round(cy * rotCanvas.height);
    const sw = Math.max(32, Math.round(cw * rotCanvas.width));
    const sh = Math.max(32, Math.round(ch * rotCanvas.height));

    const outCanvas = document.createElement("canvas");
    outCanvas.width = sw;
    outCanvas.height = sh;
    const oCtx = outCanvas.getContext("2d");
    if (!oCtx) throw new Error("Canvas 2D context unavailable");
    oCtx.fillStyle = "#FFFFFF";
    oCtx.fillRect(0, 0, sw, sh);
    oCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return outCanvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * On-device Scanner Enhancement ("Magic Document" filter).
 *
 * Uses local illumination normalization (downsampled morphological background estimation)
 * to remove shadows and uneven lighting, whitens paper background to crisp white,
 * and boosts ink contrast while preserving subtle pen/highlighter colors.
 * Runs 100% on device — never overwrites or destroys the original image.
 */
export async function enhanceDocumentToScanBlob(
  originalBlob: Blob,
  rotation: 0 | 90 | 180 | 270 = 0,
  cropRect?: StudyDiagramBox | null,
  maxDimension = SCAN_MAX_DIMENSION
): Promise<Blob> {
  const canvas = await renderCroppedRotatedCanvas(
    originalBlob,
    rotation,
    cropRect,
    maxDimension
  );
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  const imgData = ctx.getImageData(0, 0, width, height);
  const cleaned = runCleanDocumentPipeline({
    rgba: imgData.data,
    width,
    height,
  });

  const outCanvas = document.createElement("canvas");
  outCanvas.width = cleaned.width;
  outCanvas.height = cleaned.height;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) throw new Error("Canvas 2D context unavailable");
  const outImgData = outCtx.createImageData(cleaned.width, cleaned.height);
  outImgData.data.set(cleaned.rgba);
  outCtx.putImageData(outImgData, 0, 0);

  // sRGB JPEG @ 0.85, max 2400px long edge, EXIF stripped by canvas re-encode
  return await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (res) => {
        if (res) resolve(res);
        else reject(new Error("Scan enhancement failed"));
      },
      "image/jpeg",
      SCAN_JPEG_QUALITY
    );
  });
}

/**
 * Renders the active display blob (with crop + rotation) as a compressed JPEG data URL
 * for PDF export or OCR.
 */
export function getEffectiveScanRotation(page: {
  rotation: 0 | 90 | 180 | 270;
  scanBlobRotation?: 0 | 90 | 180 | 270;
}): 0 | 90 | 180 | 270 {
  const baked = page.scanBlobRotation ?? page.rotation ?? 0;
  return (((page.rotation || 0) - baked + 360) % 360) as 0 | 90 | 180 | 270;
}

export async function renderPageDisplayToJpegDataUrl(
  page: {
    imageBlob: Blob;
    scanBlob?: Blob;
    scanBlobRotation?: 0 | 90 | 180 | 270;
    displayMode?: "scan" | "original";
    rotation: 0 | 90 | 180 | 270;
    cropRect?: StudyDiagramBox;
    annotations?: PageAnnotation[];
  },
  maxDimension = 1400,
  quality = 0.78
): Promise<string> {
  // If scanBlob exists and displayMode is scan, apply any delta rotation since scanBlob was generated
  const canvas =
    page.displayMode === "scan" && page.scanBlob
      ? await renderCroppedRotatedCanvas(
          page.scanBlob,
          getEffectiveScanRotation(page),
          null,
          maxDimension
        )
      : await renderCroppedRotatedCanvas(
          page.imageBlob,
          page.rotation,
          page.cropRect,
          maxDimension
        );

  if (page.annotations && page.annotations.length > 0) {
    const ctx = canvas.getContext("2d");
    if (ctx) {
      drawAnnotationsOnCanvas(ctx, canvas.width, canvas.height, page.annotations);
    }
  }

  return canvas.toDataURL("image/jpeg", quality);
}
