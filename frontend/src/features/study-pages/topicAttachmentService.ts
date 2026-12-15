import { db } from "../../lib/db";
import { localDb } from "../../services/localDbService";
import { isNativePlatform } from "../../lib/backendUrl";
import { compressImageToJpegBlob } from "./studyPagesService";
import type { StudyPageRecord } from "./types";

export type TopicAttachmentField = "weak" | "important";

export interface DraftTopicAttachment {
  tempId: string;
  file: Blob;
  fileName: string;
  mimeType: string;
  isImage: boolean;
  previewUrl?: string;
}

export interface SavedTopicAttachment {
  id: string;
  logId: string;
  field: TopicAttachmentField;
  blob: Blob;
  fileName: string;
  mimeType: string;
  isImage: boolean;
  addedAt: string;
}

function cleanUser(userId?: string | null): string {
  return userId?.trim() || "guest";
}

function makeNoteKey(field: TopicAttachmentField, logId: string): string {
  return field === "weak" ? `log_weak::${logId}` : `log_important::${logId}`;
}

function parseNoteKey(noteId: string): { field: TopicAttachmentField; logId: string } | null {
  if (noteId.startsWith("log_weak::")) {
    return { field: "weak", logId: noteId.slice("log_weak::".length) };
  }
  if (noteId.startsWith("log_important::")) {
    return { field: "important", logId: noteId.slice("log_important::".length) };
  }
  return null;
}

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `tatt_${crypto.randomUUID()}`;
  }
  return `tatt_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Local-only attachment storage for Time Log Weak & Important topics (Part 10).
 * Uses IndexedDB `study_pages` store (per-user isolated, guest supported,
 * migrated on guest->login, NEVER synced to the server).
 */
export const topicAttachmentService = {
  async saveDraftsForLog(params: {
    folderId: string;
    logId: string;
    field: TopicAttachmentField;
    drafts: DraftTopicAttachment[];
    userId?: string | null;
  }): Promise<void> {
    if (params.drafts.length === 0) return;
    const uid = cleanUser(params.userId);
    const noteId = makeNoteKey(params.field, params.logId);
    const now = new Date().toISOString();

    for (let i = 0; i < params.drafts.length; i++) {
      const d = params.drafts[i];
      let finalBlob = d.file;
      let width = 0;
      let height = 0;
      let mimeType = d.mimeType || "application/octet-stream";

      if (d.isImage) {
        const compressed = await compressImageToJpegBlob(d.file, 1600, 0.8);
        finalBlob = compressed.blob;
        width = compressed.width;
        height = compressed.height;
        mimeType = "image/jpeg";
      }

      const record: StudyPageRecord = {
        id: makeId(),
        userId: uid,
        folderId: params.folderId,
        noteId,
        pageOrder: i,
        addedAt: now,
        source: "gallery",
        rotation: 0,
        imageBlob: finalBlob,
        width,
        height,
        sizeBytes: finalBlob.size,
        // Store filename & mimeType safely in typedText metadata JSON (never synced)
        typedText: JSON.stringify({
          fileName: d.fileName || (d.isImage ? `photo_${i + 1}.jpg` : `file_${i + 1}`),
          mimeType,
          isImage: d.isImage,
        }),
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
        deletedAt: null,
      };
      await localDb.put("study_pages", record);
    }
  },

  async listByFolder(
    folderId: string,
    userId?: string | null
  ): Promise<Record<string, { weak: SavedTopicAttachment[]; important: SavedTopicAttachment[] }>> {
    const uid = cleanUser(userId);
    const rows = await db.study_pages
      .where("[userId+folderId]")
      .equals([uid, folderId])
      .toArray();

    const grouped: Record<
      string,
      { weak: SavedTopicAttachment[]; important: SavedTopicAttachment[] }
    > = {};

    const sorted = rows
      .filter((r) => !r.isDeleted && r.noteId.startsWith("log_"))
      .sort((a, b) => a.pageOrder - b.pageOrder);

    for (const r of sorted) {
      const parsedKey = parseNoteKey(r.noteId);
      if (!parsedKey) continue;

      let meta: { fileName?: string; mimeType?: string; isImage?: boolean } = {};
      try {
        if (r.typedText) meta = JSON.parse(r.typedText);
      } catch {}

      const mimeType = meta.mimeType || r.imageBlob?.type || "application/octet-stream";
      const isImage =
        typeof meta.isImage === "boolean" ? meta.isImage : mimeType.startsWith("image/");
      const fileName = meta.fileName || (isImage ? "Photo.jpg" : "Attachment");

      if (!grouped[parsedKey.logId]) {
        grouped[parsedKey.logId] = { weak: [], important: [] };
      }

      grouped[parsedKey.logId][parsedKey.field].push({
        id: r.id,
        logId: parsedKey.logId,
        field: parsedKey.field,
        blob: r.imageBlob,
        fileName,
        mimeType,
        isImage,
        addedAt: r.addedAt || r.createdAt,
      });
    }

    return grouped;
  },

  async deleteForLog(logId: string, userId?: string | null): Promise<void> {
    const uid = cleanUser(userId);
    for (const field of ["weak", "important"] as const) {
      const noteId = makeNoteKey(field, logId);
      const rows = await db.study_pages
        .where("[userId+noteId]")
        .equals([uid, noteId])
        .toArray();
      for (const r of rows) {
        await localDb.hardDelete("study_pages", uid, r.id);
      }
    }
  },
};

/**
 * Opens a non-image file attachment using the system app / browser download.
 */
export async function openAttachmentWithSystemApp(att: SavedTopicAttachment): Promise<void> {
  if (isNativePlatform()) {
    try {
      // On Android WebView, trigger native Share/Open sheet via Web Share or download blob
      const file = new File([att.blob], att.fileName, { type: att.mimeType });
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        if (typeof navigator.canShare !== "function" || navigator.canShare({ files: [file] })) {
          await navigator.share({ title: att.fileName, files: [file] });
          return;
        }
      }
    } catch {
      // Fall through to blob open
    }
  }

  const url = URL.createObjectURL(att.blob);
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.download = att.fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
