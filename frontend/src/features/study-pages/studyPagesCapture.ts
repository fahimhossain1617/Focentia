import { Capacitor } from "@capacitor/core";
import { isNativePlatform } from "../../lib/backendUrl";

export type CaptureOutcome =
  | { status: "ok"; blobs: Blob[]; failedCount?: number }
  | { status: "cancelled" }
  | { status: "denied" }
  | { status: "scanner_unavailable" }
  | { status: "scanner_downloading" }
  | { status: "error"; message: string };

export interface CaptureProgressCallbacks {
  onFilesSelected?: (total: number) => void;
  onProgress?: (current: number, total: number) => void;
}

function nextAnimationFrame(): Promise<void> {
  if (typeof requestAnimationFrame !== "undefined") {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  return new Promise((resolve) => setTimeout(resolve, 16));
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function uriToBlob(uri: string): Promise<Blob> {
  const fetchUrl =
    uri.startsWith("http://") ||
    uri.startsWith("https://") ||
    uri.startsWith("blob:") ||
    uri.startsWith("data:")
      ? uri
      : Capacitor.convertFileSrc(uri);

  const response = await fetch(fetchUrl);
  if (!response.ok) {
    throw new Error("Could not read captured image file.");
  }
  return await response.blob();
}

function isCancelError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err || "").toLowerCase();
  return (
    msg.includes("cancel") ||
    msg.includes("dismiss") ||
    msg.includes("no image") ||
    msg.includes("user cancelled") ||
    msg.includes("activity_canceled")
  );
}

function isDeniedError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err || "").toLowerCase();
  return msg.includes("permission") || msg.includes("denied") || msg.includes("not authorized");
}

/**
 * Multi-page clean document scan via @capacitor-mlkit/document-scanner (Android native only).
 * Handles unavailable / downloading ML Kit module gracefully so UI can offer Camera instead.
 */
export async function scanDocumentPagesNative(
  callbacks?: CaptureProgressCallbacks
): Promise<CaptureOutcome> {
  if (!isNativePlatform()) {
    return { status: "scanner_unavailable" };
  }

  try {
    const mod = await import("@capacitor-mlkit/document-scanner");
    const { DocumentScanner } = mod;

    // Check if the Google ML Kit Document Scanner module is ready on this device
    if (typeof DocumentScanner.isGoogleDocumentScannerModuleAvailable === "function") {
      try {
        const availability = await DocumentScanner.isGoogleDocumentScannerModuleAvailable();
        if (!availability?.available) {
          // Trigger background download if supported, and inform user immediately
          if (typeof DocumentScanner.installGoogleDocumentScannerModule === "function") {
            DocumentScanner.installGoogleDocumentScannerModule().catch(() => {});
            return { status: "scanner_downloading" };
          }
          return { status: "scanner_unavailable" };
        }
      } catch {
        // Proceed to scanDocument which will either succeed or throw a clear module error
      }
    }

    // Use BASE mode so Google ML Kit returns the cropped, perspective-corrected page
    // WITHOUT its vendor Enhance/Filters/Clean UI. Focentia's own Clean Document pipeline
    // processes the cropped page afterward.
    const result = await DocumentScanner.scanDocument({
      scannerMode: "BASE",
      galleryImportAllowed: true,
      pageLimit: 25,
      resultFormats: "JPEG",
    });

    const uris = result?.scannedImages || [];
    if (uris.length === 0) {
      return { status: "cancelled" };
    }

    callbacks?.onFilesSelected?.(uris.length);
    await nextAnimationFrame();

    const blobs: Blob[] = [];
    let failedCount = 0;
    for (let i = 0; i < uris.length; i++) {
      callbacks?.onProgress?.(i + 1, uris.length);
      try {
        blobs.push(await uriToBlob(uris[i]));
      } catch {
        failedCount++;
      }
      await yieldToUi();
    }
    if (blobs.length === 0) {
      return { status: "error", message: "Could not read scanned images." };
    }
    return { status: "ok", blobs, failedCount };
  } catch (err: unknown) {
    if (isCancelError(err)) return { status: "cancelled" };
    if (isDeniedError(err)) return { status: "denied" };

    const msg = String((err as { message?: string })?.message || err || "");
    if (/module|play.?services|unavailable|not.?available|download|install/i.test(msg)) {
      if (/download|install|pending/i.test(msg)) {
        return { status: "scanner_downloading" };
      }
      return { status: "scanner_unavailable" };
    }

    return {
      status: "error",
      message: msg || "Document scanner failed.",
    };
  }
}

/**
 * Opens the native camera directly and keeps the original photo (no forced crop).
 */
export async function captureCameraPhotoNative(): Promise<CaptureOutcome> {
  if (!isNativePlatform()) {
    return { status: "error", message: "Native camera unavailable on web." };
  }

  try {
    const { Camera, CameraResultType, CameraSource } = await import("@capacitor/camera");
    const photo = await Camera.getPhoto({
      source: CameraSource.Camera,
      resultType: CameraResultType.Uri,
      quality: 88,
      correctOrientation: true,
      allowEditing: false,
      saveToGallery: false,
    });

    const targetUri = photo.webPath || photo.path;
    if (!targetUri) {
      return { status: "cancelled" };
    }

    const blob = await uriToBlob(targetUri);
    return { status: "ok", blobs: [blob] };
  } catch (err: unknown) {
    if (isCancelError(err)) return { status: "cancelled" };
    if (isDeniedError(err)) return { status: "denied" };
    return {
      status: "error",
      message: String((err as { message?: string })?.message || "Could not open camera."),
    };
  }
}

/**
 * Opens Android's system photo picker (phone gallery / Google Photos) with multi-select.
 * Uses Android Photo Picker (zero broad storage permissions required).
 */
export async function pickGalleryPhotosNative(
  callbacks?: CaptureProgressCallbacks
): Promise<CaptureOutcome> {
  if (!isNativePlatform()) {
    return { status: "error", message: "Native gallery unavailable on web." };
  }

  try {
    const { Camera } = await import("@capacitor/camera");
    const res = await Camera.pickImages({
      quality: 88,
      limit: 25,
      correctOrientation: true,
    });

    const photos = res?.photos || [];
    if (photos.length === 0) {
      return { status: "cancelled" };
    }

    const validTargets = photos
      .map((p) => p.webPath || p.path)
      .filter((u): u is string => Boolean(u));
    if (validTargets.length === 0) {
      return { status: "cancelled" };
    }

    callbacks?.onFilesSelected?.(validTargets.length);
    await nextAnimationFrame();

    const blobs: Blob[] = [];
    let failedCount = 0;
    for (let i = 0; i < validTargets.length; i++) {
      callbacks?.onProgress?.(i + 1, validTargets.length);
      try {
        blobs.push(await uriToBlob(validTargets[i]));
      } catch {
        failedCount++;
      }
      await yieldToUi();
    }

    if (blobs.length === 0) {
      return { status: "error", message: "Could not read selected images." };
    }
    return { status: "ok", blobs, failedCount };
  } catch (err: unknown) {
    if (isCancelError(err)) return { status: "cancelled" };
    if (isDeniedError(err)) return { status: "denied" };
    return {
      status: "error",
      message: String((err as { message?: string })?.message || "Could not pick images."),
    };
  }
}
