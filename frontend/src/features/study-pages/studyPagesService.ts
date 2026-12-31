import { db } from "../../lib/db";
import { resolveOwnerId } from "../../lib/guestId";
import { localDb } from "../../services/localDbService";
import { enhanceDocumentToScanBlob } from "./scanEnhancer";
import { refineDiagramCropBox, rgbaToGrayscale } from "./diagramCropRefiner";
import type {
  PageAnnotation,
  StructuredPage,
  StudyDiagramBox,
  StudyDiagramItem,
  StudyNoteRecord,
  StudyPageRecord,
  StudyPageSource,
  StudyTypedBlock,
} from "./types";

const MAX_IMAGE_DIMENSION = 2400;
const JPEG_QUALITY = 0.85;
const AI_CONSENT_KEY_PREFIX = "focentia_study_pages_ai_consent_v1::";
const AI_USAGE_COUNT_KEY_PREFIX = "focentia_study_pages_ai_usage_v1::";
const FIRST_USE_NOTICE_KEY = "focentia_study_pages_local_notice_seen_v1";

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function cleanUser(userId?: string | null): string {
  return resolveOwnerId(userId);
}

// Per-user in-memory cache so PDF list & recently opened documents render instantaneously
interface CachedStudySummaries {
  counts: Record<string, number>;
  firstPages: Record<string, StudyPageRecord>;
}
const allNotesCache = new Map<string, StudyNoteRecord[]>();
const allSummariesCache = new Map<string, CachedStudySummaries>();
const notePagesCache = new Map<string, StudyPageRecord[]>();
const preloadInFlight = new Map<string, Promise<void>>();

function pageCacheKey(uid: string, noteId: string): string {
  return `${uid}::${noteId}`;
}

function invalidateUserSummaryCache(uid: string): void {
  allNotesCache.delete(uid);
  allSummariesCache.delete(uid);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("focusforge:study_notes_changed", { detail: { userId: uid } })
    );
  }
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; message?: string; code?: number };
  return (
    e.name === "QuotaExceededError" ||
    e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e.code === 22 ||
    e.code === 1014 ||
    (typeof e.message === "string" && /quota|storage|disk full|space/i.test(e.message))
  );
}

/**
 * Compresses an input image (Blob/File/DataURL) into a clean, reasonably sized JPEG Blob
 * suitable for IndexedDB storage and fast A4 PDF generation.
 */
export async function compressImageToJpegBlob(
  input: Blob | string,
  maxDimension = MAX_IMAGE_DIMENSION,
  quality = JPEG_QUALITY
): Promise<{ blob: Blob; width: number; height: number }> {
  const objectUrl =
    typeof input === "string" ? input : URL.createObjectURL(input);
  const shouldRevoke = typeof input !== "string";

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to decode image"));
      el.src = objectUrl;
    });

    const naturalW = img.naturalWidth || img.width || 1200;
    const naturalH = img.naturalHeight || img.height || 1600;
    const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable");
    }

    // White background so transparent PNGs don't turn black in JPEG
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error("Image compression failed"));
        },
        "image/jpeg",
        quality
      );
    });

    return { blob, width: targetW, height: targetH };
  } finally {
    if (shouldRevoke) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Renders a StudyPageRecord image with its current rotation applied into a Canvas
 * and returns a JPEG data URL or Blob (used for OCR, diagram cropping, and PDF export).
 */
export async function renderRotatedPageCanvas(
  blob: Blob,
  rotation: 0 | 90 | 180 | 270,
  maxDimension = MAX_IMAGE_DIMENSION
): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to load page image"));
      el.src = url;
    });

    const rawW = img.naturalWidth || img.width;
    const rawH = img.naturalHeight || img.height;
    const scale = Math.min(1, maxDimension / Math.max(rawW, rawH));
    const drawW = Math.max(1, Math.round(rawW * scale));
    const drawH = Math.max(1, Math.round(rawH * scale));

    const swap = rotation === 90 || rotation === 270;
    const canvas = document.createElement("canvas");
    canvas.width = swap ? drawH : drawW;
    canvas.height = swap ? drawW : drawH;

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function pageBlobToRotatedJpegDataUrl(
  blob: Blob,
  rotation: 0 | 90 | 180 | 270,
  maxDimension = MAX_IMAGE_DIMENSION,
  quality = 0.82
): Promise<string> {
  const canvas = await renderRotatedPageCanvas(blob, rotation, maxDimension);
  return canvas.toDataURL("image/jpeg", quality);
}

/**
 * Crops a normalized bounding box (0..1) from the FULL-RESOLUTION rotated original page image,
 * refined with real pixel analysis (safety margin, edge-ink expansion, spiral-binding exclusion,
 * neighbouring text-line separation, and whitespace trimming with uniform padding).
 */
export async function cropDiagramFromPage(
  blob: Blob,
  rotation: 0 | 90 | 180 | 270,
  box: StudyDiagramBox
): Promise<string> {
  // Always render full natural resolution (up to 4096px) so the crop is never taken from a downscaled image
  const sourceCanvas = await renderRotatedPageCanvas(blob, rotation, 4096);

  // Run pixel analysis on a lightweight <= 640px downscale for instant (<10ms) refinement
  let refinedBox: StudyDiagramBox = box;
  try {
    const analysisScale = Math.min(1, 640 / Math.max(sourceCanvas.width, sourceCanvas.height));
    const aw = Math.max(32, Math.round(sourceCanvas.width * analysisScale));
    const ah = Math.max(32, Math.round(sourceCanvas.height * analysisScale));
    const analysisCanvas = document.createElement("canvas");
    analysisCanvas.width = aw;
    analysisCanvas.height = ah;
    const actx = analysisCanvas.getContext("2d", { willReadFrequently: true });
    if (actx) {
      actx.fillStyle = "#FFFFFF";
      actx.fillRect(0, 0, aw, ah);
      actx.drawImage(sourceCanvas, 0, 0, aw, ah);
      const imageData = actx.getImageData(0, 0, aw, ah);
      const gray = rgbaToGrayscale(imageData.data, aw, ah);
      refinedBox = refineDiagramCropBox(gray, box);
    }
  } catch {
    // Fall back gracefully to raw normalized box if canvas pixel read is unavailable
    refinedBox = box;
  }

  const clampedX = Math.max(0, Math.min(0.95, refinedBox.x));
  const clampedY = Math.max(0, Math.min(0.95, refinedBox.y));
  const clampedW = Math.max(0.05, Math.min(1 - clampedX, refinedBox.width));
  const clampedH = Math.max(0.05, Math.min(1 - clampedY, refinedBox.height));

  const sx = Math.round(clampedX * sourceCanvas.width);
  const sy = Math.round(clampedY * sourceCanvas.height);
  const sw = Math.max(16, Math.round(clampedW * sourceCanvas.width));
  const sh = Math.max(16, Math.round(clampedH * sourceCanvas.height));

  const outCanvas = document.createElement("canvas");
  outCanvas.width = sw;
  outCanvas.height = sh;
  const ctx = outCanvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  return outCanvas.toDataURL("image/jpeg", 0.9);
}

export const studyPagesService = {
  // ── Consent & Local-Only AI Usage Counter (no paywall, no limit) ──────────
  hasAiConsent(userId?: string | null): boolean {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(`${AI_CONSENT_KEY_PREFIX}${cleanUser(userId)}`) === "1";
    } catch {
      return false;
    }
  },

  setAiConsent(userId?: string | null): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(`${AI_CONSENT_KEY_PREFIX}${cleanUser(userId)}`, "1");
    } catch {
      // ignore storage errors for tiny flag
    }
  },

  revokeAiConsent(userId?: string | null): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.removeItem(`${AI_CONSENT_KEY_PREFIX}${cleanUser(userId)}`);
    } catch {
      // ignore
    }
  },

  getLocalAiConversionCount(userId?: string | null): number {
    if (typeof window === "undefined") return 0;
    try {
      const raw = localStorage.getItem(`${AI_USAGE_COUNT_KEY_PREFIX}${cleanUser(userId)}`);
      const parsed = Number.parseInt(raw || "0", 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  },

  incrementLocalAiConversionCount(userId?: string | null, delta = 1): number {
    const next = this.getLocalAiConversionCount(userId) + Math.max(1, delta);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(`${AI_USAGE_COUNT_KEY_PREFIX}${cleanUser(userId)}`, String(next));
      } catch {
        // ignore
      }
    }
    return next;
  },

  hasSeenLocalNotice(): boolean {
    if (typeof window === "undefined") return true;
    try {
      return localStorage.getItem(FIRST_USE_NOTICE_KEY) === "1";
    } catch {
      return true;
    }
  },

  markLocalNoticeSeen(): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(FIRST_USE_NOTICE_KEY, "1");
    } catch {}
  },

  getCachedAllNotes(userId?: string | null): StudyNoteRecord[] | null {
    return allNotesCache.get(cleanUser(userId)) ?? null;
  },

  getCachedAllNoteSummaries(userId?: string | null): CachedStudySummaries | null {
    return allSummariesCache.get(cleanUser(userId)) ?? null;
  },

  getCachedPagesForNote(noteId: string, userId?: string | null): StudyPageRecord[] | null {
    return notePagesCache.get(pageCacheKey(cleanUser(userId), noteId)) ?? null;
  },

  preloadForUser(userId?: string | null): Promise<void> {
    const uid = cleanUser(userId);
    const existing = preloadInFlight.get(uid);
    if (existing) return existing;
    const promise = (async () => {
      try {
        const [notes] = await Promise.all([
          this.listAllNotes(uid),
          this.listAllNoteSummaries(uid),
        ]);
        // Warm pages for the first few recent documents so opening feels instant
        await Promise.all(
          notes.slice(0, 6).map((n) => this.listPagesForNote(n.id, uid).catch(() => []))
        );
      } catch {
        // Best-effort preload; ignore errors
      } finally {
        preloadInFlight.delete(uid);
      }
    })();
    preloadInFlight.set(uid, promise);
    return promise;
  },

  // ── All Notes across all folders (Standalone PDF Feature) ─────────────────
  async listAllNotes(userId?: string | null): Promise<StudyNoteRecord[]> {
    const uid = cleanUser(userId);
    const rows = await db.study_notes.where("userId").equals(uid).toArray();
    const sorted = rows
      .filter((r) => !r.isDeleted)
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() -
          new Date(a.updatedAt || a.createdAt).getTime()
      );
    allNotesCache.set(uid, sorted);
    return sorted;
  },

  async listAllNoteSummaries(
    userId?: string | null
  ): Promise<{
    counts: Record<string, number>;
    firstPages: Record<string, StudyPageRecord>;
  }> {
    const uid = cleanUser(userId);
    const pages = await db.study_pages.where("userId").equals(uid).toArray();
    const counts: Record<string, number> = {};
    const firstPages: Record<string, StudyPageRecord> = {};
    for (const p of pages) {
      if (p.isDeleted || p.noteId.startsWith("log_")) continue;
      counts[p.noteId] = (counts[p.noteId] || 0) + 1;
      const existingFirst = firstPages[p.noteId];
      if (!existingFirst || p.pageOrder < existingFirst.pageOrder) {
        firstPages[p.noteId] = p;
      }
    }
    const result = { counts, firstPages };
    allSummariesCache.set(uid, result);
    return result;
  },

  // ── Notes (Chapters) inside a Learning Folder ─────────────────────────────
  async listNotesForFolder(folderId: string, userId?: string | null): Promise<StudyNoteRecord[]> {
    const uid = cleanUser(userId);
    const rows = await db.study_notes
      .where("[userId+folderId]")
      .equals([uid, folderId])
      .toArray();
    return rows
      .filter((r) => !r.isDeleted)
      .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
  },

  async listFolderNoteSummaries(
    folderId: string,
    userId?: string | null
  ): Promise<{
    counts: Record<string, number>;
    firstPages: Record<string, StudyPageRecord>;
  }> {
    const uid = cleanUser(userId);
    const pages = await db.study_pages
      .where("[userId+folderId]")
      .equals([uid, folderId])
      .toArray();
    const counts: Record<string, number> = {};
    const firstPages: Record<string, StudyPageRecord> = {};
    for (const p of pages) {
      if (p.isDeleted || p.noteId.startsWith("log_")) continue;
      counts[p.noteId] = (counts[p.noteId] || 0) + 1;
      const existingFirst = firstPages[p.noteId];
      if (!existingFirst || p.pageOrder < existingFirst.pageOrder) {
        firstPages[p.noteId] = p;
      }
    }
    return { counts, firstPages };
  },

  async listAllPageCountsByFolder(
    folderId: string,
    userId?: string | null
  ): Promise<Record<string, number>> {
    const uid = cleanUser(userId);
    const pages = await db.study_pages
      .where("[userId+folderId]")
      .equals([uid, folderId])
      .toArray();
    const counts: Record<string, number> = {};
    for (const p of pages) {
      if (p.isDeleted || p.noteId.startsWith("log_")) continue;
      counts[p.noteId] = (counts[p.noteId] || 0) + 1;
    }
    return counts;
  },

  async createNote(
    folderId: string,
    title: string,
    userId?: string | null
  ): Promise<StudyNoteRecord> {
    const uid = cleanUser(userId);
    const now = new Date().toISOString();
    const note: StudyNoteRecord = {
      id: makeId("snote"),
      userId: uid,
      folderId,
      title: title.trim(),
      createdAt: now,
      updatedAt: now,
      isDeleted: false,
      deletedAt: null,
    };
    await localDb.put("study_notes", note);
    invalidateUserSummaryCache(uid);
    notePagesCache.set(pageCacheKey(uid, note.id), []);
    return note;
  },

  async renameNote(
    noteId: string,
    newTitle: string,
    userId?: string | null
  ): Promise<StudyNoteRecord | null> {
    const uid = cleanUser(userId);
    const existing = await localDb.get<StudyNoteRecord>("study_notes", uid, noteId);
    if (!existing) return null;
    const updated: StudyNoteRecord = {
      ...existing,
      title: newTitle.trim(),
      updatedAt: new Date().toISOString(),
    };
    await localDb.put("study_notes", updated);
    invalidateUserSummaryCache(uid);
    return updated;
  },

  async saveNoteShareInfo(
    noteId: string,
    share: { shareId: string; shareUrl: string; shareExpiresAt: string } | null,
    userId?: string | null
  ): Promise<StudyNoteRecord | null> {
    const uid = cleanUser(userId);
    const existing = await localDb.get<StudyNoteRecord>("study_notes", uid, noteId);
    if (!existing) return null;
    const updated: StudyNoteRecord = {
      ...existing,
      shareId: share ? share.shareId : null,
      shareUrl: share ? share.shareUrl : null,
      shareExpiresAt: share ? share.shareExpiresAt : null,
      updatedAt: new Date().toISOString(),
    };
    await localDb.put("study_notes", updated);
    invalidateUserSummaryCache(uid);
    return updated;
  },

  async deleteNote(noteId: string, userId?: string | null): Promise<void> {
    const uid = cleanUser(userId);
    await localDb.hardDelete("study_notes", uid, noteId);
    const pages = await db.study_pages
      .where("[userId+noteId]")
      .equals([uid, noteId])
      .toArray();
    for (const p of pages) {
      await localDb.hardDelete("study_pages", uid, p.id);
    }
    invalidateUserSummaryCache(uid);
    notePagesCache.delete(pageCacheKey(uid, noteId));
  },

  async deleteNoteWithUndo(
    noteId: string,
    userId?: string | null
  ): Promise<{ note: StudyNoteRecord; pages: StudyPageRecord[] } | null> {
    const uid = cleanUser(userId);
    const note = await localDb.get<StudyNoteRecord>("study_notes", uid, noteId);
    if (!note) return null;
    const pages = (
      await db.study_pages
        .where("[userId+noteId]")
        .equals([uid, noteId])
        .toArray()
    ).filter((p) => !p.isDeleted);

    await localDb.softDelete("study_notes", uid, noteId);
    for (const p of pages) {
      await localDb.softDelete("study_pages", uid, p.id);
    }
    invalidateUserSummaryCache(uid);
    notePagesCache.delete(pageCacheKey(uid, noteId));
    return { note, pages };
  },

  async restoreDeletedNote(
    snapshot: { note: StudyNoteRecord; pages: StudyPageRecord[] },
    userId?: string | null
  ): Promise<void> {
    const uid = cleanUser(userId);
    const now = new Date().toISOString();
    await localDb.put("study_notes", {
      ...snapshot.note,
      userId: uid,
      isDeleted: false,
      deletedAt: null,
      updatedAt: now,
    });
    if (snapshot.pages.length > 0) {
      await localDb.bulkPut(
        "study_pages",
        snapshot.pages.map((p) => ({
          ...p,
          userId: uid,
          isDeleted: false,
          deletedAt: null,
          updatedAt: now,
        }))
      );
    }
    invalidateUserSummaryCache(uid);
    notePagesCache.delete(pageCacheKey(uid, snapshot.note.id));
  },

  // ── Pages inside a Note ───────────────────────────────────────────────────
  async listPagesForNote(noteId: string, userId?: string | null): Promise<StudyPageRecord[]> {
    const uid = cleanUser(userId);
    const rows = await db.study_pages
      .where("[userId+noteId]")
      .equals([uid, noteId])
      .toArray();
    const sorted = rows
      .filter((r) => !r.isDeleted)
      .sort((a, b) => a.pageOrder - b.pageOrder);
    notePagesCache.set(pageCacheKey(uid, noteId), sorted);
    return sorted;
  },

  async addPagesBatch(
    params: {
      folderId: string;
      noteId: string;
      inputs: Array<Blob | string>;
      source: StudyPageSource;
      displayMode?: "scan" | "original";
      scanBlobs?: Array<Blob | undefined>;
      onProgress?: (current: number, total: number) => void;
    },
    userId?: string | null
  ): Promise<{ created: StudyPageRecord[]; failedCount: number }> {
    const uid = cleanUser(userId);
    const existing = await this.listPagesForNote(params.noteId, uid);
    let nextOrder = existing.length;
    const now = new Date().toISOString();
    const created: StudyPageRecord[] = [];
    const chosenMode = params.displayMode || "scan";
    const total = params.inputs.length;
    let failedCount = 0;

    const yieldFrame = () =>
      new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame !== "undefined") {
          requestAnimationFrame(() => resolve());
        } else {
          setTimeout(resolve, 16);
        }
      });

    for (let i = 0; i < total; i++) {
      params.onProgress?.(i + 1, total);
      try {
        const input = params.inputs[i];
        const { blob, width, height } = await compressImageToJpegBlob(input);
        let scanBlob = params.scanBlobs?.[i];
        if (chosenMode === "scan" && !scanBlob) {
          try {
            scanBlob = await enhanceDocumentToScanBlob(blob, 0, null);
          } catch {
            scanBlob = undefined;
          }
        }
        const page: StudyPageRecord = {
          id: makeId("spage"),
          userId: uid,
          folderId: params.folderId,
          noteId: params.noteId,
          pageOrder: nextOrder++,
          addedAt: now,
          source: params.source,
          rotation: 0,
          imageBlob: blob,
          scanBlob,
          scanBlobRotation: scanBlob ? 0 : undefined,
          displayMode: chosenMode,
          width,
          height,
          sizeBytes: blob.size,
          createdAt: now,
          updatedAt: now,
          isDeleted: false,
          deletedAt: null,
        };
        await localDb.put("study_pages", page);
        created.push(page);
      } catch (err) {
        if (isQuotaExceededError(err)) {
          throw err;
        }
        failedCount++;
      }
      await yieldFrame();
    }

    if (created.length > 0) {
      const note = await localDb.get<StudyNoteRecord>("study_notes", uid, params.noteId);
      if (note) {
        await localDb.put("study_notes", { ...note, updatedAt: new Date().toISOString() });
      }
      invalidateUserSummaryCache(uid);
      notePagesCache.delete(pageCacheKey(uid, params.noteId));
    }

    return { created, failedCount };
  },

  async addPages(
    params: {
      folderId: string;
      noteId: string;
      inputs: Array<Blob | string>;
      source: StudyPageSource;
      displayMode?: "scan" | "original";
      scanBlobs?: Array<Blob | undefined>;
    },
    userId?: string | null
  ): Promise<StudyPageRecord[]> {
    const res = await this.addPagesBatch(params, userId);
    return res.created;
  },

  async rotatePage(
    pageId: string,
    userId?: string | null
  ): Promise<StudyPageRecord | null> {
    const uid = cleanUser(userId);
    const existing = await localDb.get<StudyPageRecord>("study_pages", uid, pageId);
    if (!existing) return null;
    const prevRotation = (existing.rotation || 0) as 0 | 90 | 180 | 270;
    const nextRotation = ((prevRotation + 90) % 360) as 0 | 90 | 180 | 270;
    // Instant rotation: preserve scanBlob & record its baked rotation so UI rotates with 0ms CSS transform
    const preservedScanRotation = existing.scanBlob
      ? ((existing.scanBlobRotation ?? prevRotation) as 0 | 90 | 180 | 270)
      : undefined;
    const updated: StudyPageRecord = {
      ...existing,
      rotation: nextRotation,
      scanBlobRotation: preservedScanRotation,
      updatedAt: new Date().toISOString(),
    };
    await localDb.put("study_pages", updated);
    return updated;
  },

  async setPageDisplayMode(
    pageId: string,
    mode: "scan" | "original",
    userId?: string | null
  ): Promise<StudyPageRecord | null> {
    const uid = cleanUser(userId);
    const existing = await localDb.get<StudyPageRecord>("study_pages", uid, pageId);
    if (!existing) return null;
    let scanBlob = existing.scanBlob;
    let scanBlobRotation = existing.scanBlobRotation;
    if (mode === "scan" && !scanBlob) {
      scanBlob = await enhanceDocumentToScanBlob(
        existing.imageBlob,
        existing.rotation,
        existing.cropRect
      );
      scanBlobRotation = existing.rotation;
    }
    const updated: StudyPageRecord = {
      ...existing,
      displayMode: mode,
      scanBlob,
      scanBlobRotation: scanBlob ? (scanBlobRotation ?? existing.rotation) : undefined,
      updatedAt: new Date().toISOString(),
    };
    await localDb.put("study_pages", updated);
    return updated;
  },

  async updatePageCrop(
    pageId: string,
    cropRect: StudyDiagramBox | undefined,
    userId?: string | null
  ): Promise<StudyPageRecord | null> {
    const uid = cleanUser(userId);
    const existing = await localDb.get<StudyPageRecord>("study_pages", uid, pageId);
    if (!existing) return null;
    let nextScanBlob = existing.scanBlob;
    let nextScanRotation = existing.scanBlobRotation;
    if (existing.displayMode === "scan" || existing.scanBlob) {
      try {
        nextScanBlob = await enhanceDocumentToScanBlob(
          existing.imageBlob,
          existing.rotation,
          cropRect
        );
        nextScanRotation = existing.rotation;
      } catch {
        nextScanBlob = undefined;
        nextScanRotation = undefined;
      }
    }
    const updated: StudyPageRecord = {
      ...existing,
      cropRect,
      scanBlob: nextScanBlob,
      scanBlobRotation: nextScanRotation,
      updatedAt: new Date().toISOString(),
    };
    await localDb.put("study_pages", updated);
    return updated;
  },

  async savePageAnnotations(
    pageId: string,
    annotations: PageAnnotation[],
    userId?: string | null
  ): Promise<StudyPageRecord | null> {
    const uid = cleanUser(userId);
    const existing = await localDb.get<StudyPageRecord>("study_pages", uid, pageId);
    if (!existing) return null;
    const updated: StudyPageRecord = {
      ...existing,
      annotations,
      updatedAt: new Date().toISOString(),
    };
    await localDb.put("study_pages", updated);
    return updated;
  },

  async deletePagesWithUndo(
    pageIds: string[],
    noteId: string,
    userId?: string | null
  ): Promise<{ deleted: StudyPageRecord[]; remaining: StudyPageRecord[] }> {
    const uid = cleanUser(userId);
    const deleted: StudyPageRecord[] = [];
    for (const id of pageIds) {
      const existing = await localDb.get<StudyPageRecord>("study_pages", uid, id);
      if (existing) {
        deleted.push(existing);
        await localDb.softDelete("study_pages", uid, id);
      }
    }
    const remaining = await this.listPagesForNote(noteId, uid);
    const now = new Date().toISOString();
    const reindexed = remaining.map((p, idx) => ({
      ...p,
      pageOrder: idx,
      updatedAt: now,
    }));
    if (reindexed.length > 0) {
      await localDb.bulkPut("study_pages", reindexed);
    }
    return { deleted, remaining: reindexed };
  },

  async restoreDeletedPages(
    snapshots: StudyPageRecord[],
    userId?: string | null
  ): Promise<StudyPageRecord[]> {
    if (snapshots.length === 0) return [];
    const uid = cleanUser(userId);
    const noteId = snapshots[0].noteId;
    const current = await this.listPagesForNote(noteId, uid);
    const now = new Date().toISOString();
    const merged = [...current];
    const sortedSnaps = [...snapshots].sort((a, b) => a.pageOrder - b.pageOrder);
    for (const snap of sortedSnaps) {
      const insertAt = Math.max(0, Math.min(merged.length, snap.pageOrder));
      merged.splice(insertAt, 0, {
        ...snap,
        userId: uid,
        isDeleted: false,
        deletedAt: null,
        updatedAt: now,
      });
    }
    const reindexed = merged.map((p, idx) => ({
      ...p,
      pageOrder: idx,
      updatedAt: now,
    }));
    await localDb.bulkPut("study_pages", reindexed);
    invalidateUserSummaryCache(uid);
    if (sortedSnaps[0]?.noteId) {
      notePagesCache.set(pageCacheKey(uid, sortedSnaps[0].noteId), reindexed);
    }
    return reindexed;
  },

  async reorderPages(
    noteId: string,
    orderedPageIds: string[],
    userId?: string | null
  ): Promise<StudyPageRecord[]> {
    const uid = cleanUser(userId);
    const current = await this.listPagesForNote(noteId, uid);
    const byId = new Map(current.map((p) => [p.id, p]));
    const now = new Date().toISOString();
    const updatedList: StudyPageRecord[] = [];

    orderedPageIds.forEach((id, index) => {
      const found = byId.get(id);
      if (found) {
        updatedList.push({
          ...found,
          pageOrder: index,
          updatedAt: now,
        });
      }
    });

    // Append any pages not in orderedPageIds safely
    for (const p of current) {
      if (!orderedPageIds.includes(p.id)) {
        updatedList.push({
          ...p,
          pageOrder: updatedList.length,
          updatedAt: now,
        });
      }
    }

    await localDb.bulkPut("study_pages", updatedList);
    return updatedList;
  },

  /**
   * Soft-deletes a page and re-numbers remaining pages immediately.
   * Returns the deleted page snapshot so Undo can restore it cleanly.
   */
  async deletePageWithUndo(
    pageId: string,
    noteId: string,
    userId?: string | null
  ): Promise<{ deleted: StudyPageRecord | null; remaining: StudyPageRecord[] }> {
    const uid = cleanUser(userId);
    const existing = await localDb.get<StudyPageRecord>("study_pages", uid, pageId);
    if (!existing) {
      const remaining = await this.listPagesForNote(noteId, uid);
      return { deleted: null, remaining };
    }

    await localDb.softDelete("study_pages", uid, pageId);
    const remaining = await this.listPagesForNote(noteId, uid);
    const reindexed = remaining.map((p, idx) => ({
      ...p,
      pageOrder: idx,
      updatedAt: new Date().toISOString(),
    }));
    if (reindexed.length > 0) {
      await localDb.bulkPut("study_pages", reindexed);
    }
    invalidateUserSummaryCache(uid);
    notePagesCache.set(pageCacheKey(uid, noteId), reindexed);

    return { deleted: existing, remaining: reindexed };
  },

  async restoreDeletedPage(
    pageSnapshot: StudyPageRecord,
    userId?: string | null
  ): Promise<StudyPageRecord[]> {
    const uid = cleanUser(userId);
    const current = await this.listPagesForNote(pageSnapshot.noteId, uid);
    const insertAt = Math.max(0, Math.min(current.length, pageSnapshot.pageOrder));

    const restored: StudyPageRecord = {
      ...pageSnapshot,
      userId: uid,
      isDeleted: false,
      deletedAt: null,
      updatedAt: new Date().toISOString(),
    };

    const merged = [...current];
    merged.splice(insertAt, 0, restored);
    const reindexed = merged.map((p, idx) => ({
      ...p,
      pageOrder: idx,
      updatedAt: new Date().toISOString(),
    }));
    await localDb.bulkPut("study_pages", reindexed);
    invalidateUserSummaryCache(uid);
    notePagesCache.set(pageCacheKey(uid, pageSnapshot.noteId), reindexed);
    return reindexed;
  },

  async saveTypedTextAndDiagrams(
    pageId: string,
    updates: {
      structuredPage?: StructuredPage | null;
      typedBlocks?: StudyTypedBlock[];
      typedText?: string;
      diagrams?: StudyDiagramItem[];
      activeVersion?: "original" | "typed";
    },
    userId?: string | null
  ): Promise<StudyPageRecord | null> {
    const uid = cleanUser(userId);
    const existing = await localDb.get<StudyPageRecord>("study_pages", uid, pageId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: StudyPageRecord = {
      ...existing,
      structuredPage:
        updates.structuredPage === null
          ? undefined
          : updates.structuredPage !== undefined
          ? updates.structuredPage
          : existing.structuredPage,
      typedBlocks: updates.typedBlocks !== undefined ? updates.typedBlocks : existing.typedBlocks,
      typedText: updates.typedText !== undefined ? updates.typedText : existing.typedText,
      typedUpdatedAt:
        updates.structuredPage !== undefined ||
        updates.typedBlocks !== undefined ||
        updates.typedText !== undefined
          ? now
          : existing.typedUpdatedAt,
      diagrams: updates.diagrams !== undefined ? updates.diagrams : existing.diagrams,
      activeVersion:
        updates.activeVersion !== undefined ? updates.activeVersion : existing.activeVersion,
      updatedAt: now,
    };
    await localDb.put("study_pages", updated);
    return updated;
  },

  async setPageActiveVersion(
    pageId: string,
    version: "original" | "typed",
    userId?: string | null
  ): Promise<StudyPageRecord | null> {
    const uid = cleanUser(userId);
    const existing = await localDb.get<StudyPageRecord>("study_pages", uid, pageId);
    if (!existing) return null;
    const updated: StudyPageRecord = {
      ...existing,
      activeVersion: version,
      updatedAt: new Date().toISOString(),
    };
    await localDb.put("study_pages", updated);
    return updated;
  },
};
