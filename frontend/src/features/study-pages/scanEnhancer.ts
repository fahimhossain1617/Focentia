import type { StudyDiagramBox } from "./types";

const SCAN_MAX_DIMENSION = 1500;
const SCAN_JPEG_QUALITY = 0.8;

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

  // 1. Estimate smooth local background lighting via a tiny downsampled canvas (box-blur proxy)
  const bgW = Math.max(16, Math.round(width / 24));
  const bgH = Math.max(16, Math.round(height / 24));
  const bgCanvas = document.createElement("canvas");
  bgCanvas.width = bgW;
  bgCanvas.height = bgH;
  const bgCtx = bgCanvas.getContext("2d", { willReadFrequently: true });

  // Upscale background back to full size smoothly for per-pixel division
  const bgFullCanvas = document.createElement("canvas");
  bgFullCanvas.width = width;
  bgFullCanvas.height = height;
  const bgFullCtx = bgFullCanvas.getContext("2d", { willReadFrequently: true });

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  if (bgCtx && bgFullCtx) {
    bgCtx.drawImage(canvas, 0, 0, bgW, bgH);

    // Brighten background estimate slightly using 3x3 max-ish pass so ink strokes don't darken local paper estimate
    const small = bgCtx.getImageData(0, 0, bgW, bgH);
    const sData = small.data;
    const dilated = new Uint8ClampedArray(sData.length);
    for (let y = 0; y < bgH; y++) {
      for (let x = 0; x < bgW; x++) {
        let maxR = 0;
        let maxG = 0;
        let maxB = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = Math.min(bgH - 1, Math.max(0, y + dy));
          for (let dx = -1; dx <= 1; dx++) {
            const nx = Math.min(bgW - 1, Math.max(0, x + dx));
            const idx = (ny * bgW + nx) * 4;
            if (sData[idx] > maxR) maxR = sData[idx];
            if (sData[idx + 1] > maxG) maxG = sData[idx + 1];
            if (sData[idx + 2] > maxB) maxB = sData[idx + 2];
          }
        }
        const outIdx = (y * bgW + x) * 4;
        dilated[outIdx] = maxR;
        dilated[outIdx + 1] = maxG;
        dilated[outIdx + 2] = maxB;
        dilated[outIdx + 3] = 255;
      }
    }
    small.data.set(dilated);
    bgCtx.putImageData(small, 0, 0);

    bgFullCtx.imageSmoothingEnabled = true;
    bgFullCtx.imageSmoothingQuality = "high";
    bgFullCtx.drawImage(bgCanvas, 0, 0, width, height);
    const bgData = bgFullCtx.getImageData(0, 0, width, height).data;

    // 2. Illumination normalization + paper whitening + crisp ink contrast curve
    for (let i = 0; i < data.length; i += 4) {
      const br = Math.max(45, bgData[i]);
      const bg = Math.max(45, bgData[i + 1]);
      const bb = Math.max(45, bgData[i + 2]);

      // Normalize pixel against local paper brightness
      let r = (data[i] / br) * 255;
      let g = (data[i + 1] / bg) * 255;
      let b = (data[i + 2] / bb) * 255;

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      if (luma >= 218) {
        // Pure clean white paper
        r = 255;
        g = 255;
        b = 255;
      } else {
        // Smooth contrast stretch for crisp handwriting & diagrams while keeping ink color
        const t = Math.max(0, Math.min(1, (luma - 32) / (218 - 32)));
        // Gentle S-curve: darkens ink strokes, lifts near-paper grays
        const curved = t * t * (3 - 2 * t);
        const targetLuma = curved * 255;
        const ratio = luma > 1 ? targetLuma / luma : 0;

        r = Math.min(255, Math.max(0, r * ratio));
        g = Math.min(255, Math.max(0, g * ratio));
        b = Math.min(255, Math.max(0, b * ratio));
      }

      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }

    ctx.putImageData(imgData, 0, 0);
  }

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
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
export async function renderPageDisplayToJpegDataUrl(
  page: {
    imageBlob: Blob;
    scanBlob?: Blob;
    displayMode?: "scan" | "original";
    rotation: 0 | 90 | 180 | 270;
    cropRect?: StudyDiagramBox;
  },
  maxDimension = 1400,
  quality = 0.78
): Promise<string> {
  // If scanBlob exists and displayMode is scan, scanBlob already has crop & rotation baked in
  if (page.displayMode === "scan" && page.scanBlob) {
    const canvas = await renderCroppedRotatedCanvas(page.scanBlob, 0, null, maxDimension);
    return canvas.toDataURL("image/jpeg", quality);
  }

  const canvas = await renderCroppedRotatedCanvas(
    page.imageBlob,
    page.rotation,
    page.cropRect,
    maxDimension
  );
  return canvas.toDataURL("image/jpeg", quality);
}
