"use client";

import { localDb, type BaseRecord } from "@/services/localDbService";
import { resolveOwnerId } from "@/lib/guestId";
import type { GloryAttachmentKind, GloryComposerAttachment } from "@/types/glory";

export interface StoredComposerAttachment extends BaseRecord {
  id: string;
  userId: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  kind: GloryAttachmentKind;
  blobRef: string;
  dataUrl?: string;
  textContent?: string;
  url?: string;
}

/**
 * Formats a byte count into a human-readable file size string.
 * Examples: 0 -> "0 B", 850 -> "850 B", 24576 -> "24 KB", 1258291 -> "1.2 MB".
 */
export function formatRealFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) {
    return kb < 10 ? `${kb.toFixed(1).replace(/\.0$/, "")} KB` : `${Math.round(kb)} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return mb < 10 ? `${mb.toFixed(1).replace(/\.0$/, "")} MB` : `${Math.round(mb)} MB`;
  }
  const gb = mb / 1024;
  return `${gb.toFixed(2).replace(/\.?0+$/, "")} GB`;
}

function buildDataUrlFromAttachment(att: GloryComposerAttachment): string | undefined {
  if (att.thumbnail && att.thumbnail.startsWith("data:")) {
    return att.thumbnail;
  }
  const inlineBase64 = att.payload?.inlineBase64;
  if (inlineBase64) {
    const mime = att.payload?.mimeType || att.mime || "application/octet-stream";
    if (inlineBase64.startsWith("data:")) return inlineBase64;
    return `data:${mime};base64,${inlineBase64}`;
  }
  return undefined;
}

/**
 * Saves a sent composer attachment payload strictly inside the device-local Dexie
 * `attachments` store, scoped by `resolveOwnerId(ownerId)`.
 * Never synced to the cloud and never accessible by another user or guest ID.
 */
export async function saveComposerAttachmentLocal(
  ownerId: string | null | undefined,
  att: GloryComposerAttachment
): Promise<string> {
  const cleanOwnerId = resolveOwnerId(ownerId);
  const blobRef = att.blobRef || att.id || `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const dataUrl = buildDataUrlFromAttachment(att);
  const textContent = att.textContent ?? att.payload?.textContent;
  const resolvedUrl = att.url ?? att.payload?.youtubeUrl;

  const record: StoredComposerAttachment = {
    id: blobRef,
    userId: cleanOwnerId,
    fileName: att.name || "attachment",
    fileSize: typeof att.size === "number" && Number.isFinite(att.size) ? att.size : 0,
    fileType: att.mime || att.payload?.mimeType || "application/octet-stream",
    kind: att.kind,
    blobRef,
    dataUrl,
    textContent,
    url: resolvedUrl,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isDeleted: false,
  };

  await localDb.put("attachments", record);
  return blobRef;
}

/**
 * Reads a locally stored composer attachment strictly for the specified owner.
 * Returns null if not found or if the record owner does not match `resolveOwnerId(ownerId)`.
 */
export async function getComposerAttachmentLocal(
  ownerId: string | null | undefined,
  blobRef: string
): Promise<StoredComposerAttachment | null> {
  if (!blobRef || typeof blobRef !== "string") return null;
  const cleanOwnerId = resolveOwnerId(ownerId);
  const record = await localDb.get<StoredComposerAttachment>("attachments", cleanOwnerId, blobRef);
  if (!record || record.userId !== cleanOwnerId) {
    return null;
  }
  return record;
}
