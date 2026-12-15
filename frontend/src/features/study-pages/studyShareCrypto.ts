import { renderPageDisplayToJpegDataUrl } from "./scanEnhancer";
import type { StudyPageRecord, StudyTypedBlock } from "./types";

export const SHARE_MAX_PAGES = 30;
export const SHARE_MAX_BYTES = 25 * 1024 * 1024; // 25 MB

export interface SharedStudyPageItem {
  pageNumber: number;
  addedAt: string;
  imageDataUrl: string;
  typedBlocks?: StudyTypedBlock[];
  activeVersion?: "original" | "typed";
}

export interface SharedStudyBundle {
  v: 1;
  title: string;
  createdAt: string;
  pages: SharedStudyPageItem[];
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Compresses up to 30 pages, builds a JSON bundle, generates a fresh random AES-256-GCM key,
 * and encrypts the bundle into `[12-byte IV || ciphertext]`.
 * Returns the opaque encrypted bytes AND the base64url key (which goes ONLY in URL `#fragment`).
 */
export async function buildEncryptedShareBundle(params: {
  noteTitle: string;
  noteCreatedAt: string;
  pages: StudyPageRecord[];
  onProgress?: (current: number, total: number) => void;
}): Promise<{ encryptedBytes: Uint8Array; fragmentKey: string; pageCount: number }> {
  const { noteTitle, noteCreatedAt, pages, onProgress } = params;
  if (pages.length === 0) {
    throw new Error("Add at least one page before sharing.");
  }
  if (pages.length > SHARE_MAX_PAGES) {
    throw new Error(`A share link can include up to ${SHARE_MAX_PAGES} pages.`);
  }

  // Adaptive compression so multi-page notes stay comfortably under 25 MB
  const maxDim = pages.length > 15 ? 1200 : 1400;
  const quality = pages.length > 15 ? 0.72 : 0.78;

  const sharedPages: SharedStudyPageItem[] = [];
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    onProgress?.(i + 1, pages.length);
    const imageDataUrl = await renderPageDisplayToJpegDataUrl(p, maxDim, quality);
    sharedPages.push({
      pageNumber: i + 1,
      addedAt: p.addedAt || p.createdAt,
      imageDataUrl,
      ...(p.typedBlocks && p.typedBlocks.length > 0
        ? { typedBlocks: p.typedBlocks, activeVersion: p.activeVersion || "typed" }
        : {}),
    });
  }

  const bundle: SharedStudyBundle = {
    v: 1,
    title: noteTitle || "Study Note",
    createdAt: noteCreatedAt,
    pages: sharedPages,
  };

  const plaintextBytes = new TextEncoder().encode(JSON.stringify(bundle));
  if (plaintextBytes.byteLength > SHARE_MAX_BYTES - 1024) {
    throw new Error("This note is over the 25 MB share limit. Try fewer pages.");
  }

  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
  const rawKey = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintextBytes);
  const cipherBytes = new Uint8Array(cipherBuf);

  const combined = new Uint8Array(iv.byteLength + cipherBytes.byteLength);
  combined.set(iv, 0);
  combined.set(cipherBytes, iv.byteLength);

  if (combined.byteLength > SHARE_MAX_BYTES) {
    throw new Error("Encrypted bundle exceeds the 25 MB limit.");
  }

  return {
    encryptedBytes: combined,
    fragmentKey: bytesToBase64Url(rawKey),
    pageCount: sharedPages.length,
  };
}

/**
 * Decrypts `[12-byte IV || ciphertext]` in the browser using the base64url key from `window.location.hash`.
 */
export async function decryptShareBundle(
  encryptedBytes: Uint8Array,
  fragmentKey: string
): Promise<SharedStudyBundle> {
  if (encryptedBytes.byteLength < 28) {
    throw new Error("Invalid encrypted data.");
  }
  const cleanKey = fragmentKey.replace(/^#/, "").trim();
  if (!cleanKey) {
    throw new Error("Missing decryption key in link.");
  }

  const rawKey = base64UrlToBytes(cleanKey);
  const key = await crypto.subtle.importKey(
    "raw",
    rawKey.buffer as ArrayBuffer,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );

  const iv = encryptedBytes.slice(0, 12);
  const ciphertext = encryptedBytes.slice(12);
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  const jsonText = new TextDecoder().decode(plainBuf);
  const parsed = JSON.parse(jsonText) as SharedStudyBundle;

  if (!parsed || !Array.isArray(parsed.pages)) {
    throw new Error("Corrupted note data.");
  }
  return parsed;
}
