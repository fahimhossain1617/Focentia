import { encodeBase64Url, decodeBase64Url, ShareLinkError } from "@/features/study-pages/studyShareCrypto";
import { resolveApiUrl } from "@/lib/backendUrl";

export interface SharedChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
}

export interface SharedChatBundle {
  v: 1;
  kind: "chat";
  title: string;
  assistantName: string;
  createdAt: string;
  messages: SharedChatMessage[];
}

/**
 * Pure helper: slices a conversation from the first message up to and including `upToIndex`.
 * Strips any private fields (userId, email, attachments, etc.).
 */
export function buildChatShareSlice<
  T extends { role: string; content?: string; timestamp?: string | number | Date }
>(messages: readonly T[], upToIndex: number): SharedChatMessage[] {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  if (!Number.isInteger(upToIndex) || upToIndex < 0) return [];
  const end = Math.min(upToIndex, messages.length - 1);
  const sliced: SharedChatMessage[] = [];
  for (let i = 0; i <= end; i += 1) {
    const m = messages[i];
    if (!m) continue;
    const role = m.role === "user" ? "user" : "assistant";
    const content = typeof m.content === "string" ? m.content : "";
    if (!content.trim()) continue;
    const ts =
      typeof m.timestamp === "string"
        ? m.timestamp
        : m.timestamp instanceof Date
          ? m.timestamp.toISOString()
          : typeof m.timestamp === "number"
            ? new Date(m.timestamp).toISOString()
            : undefined;
    sliced.push({ role, content, ...(ts ? { timestamp: ts } : {}) });
  }
  return sliced;
}

/**
 * Encrypts a SharedChatBundle with a fresh random AES-256-GCM key.
 * Key is returned as a base64url string for the URL `#fragment` only (never sent to server).
 */
export async function encryptChatShareBundle(
  bundle: SharedChatBundle
): Promise<{ encryptedBytes: Uint8Array; fragmentKey: string }> {
  const plaintext = new TextEncoder().encode(JSON.stringify(bundle));
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
  const rawKey = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext)
  );
  const combined = new Uint8Array(iv.length + ciphertext.length);
  combined.set(iv, 0);
  combined.set(ciphertext, iv.length);
  return {
    encryptedBytes: combined,
    fragmentKey: encodeBase64Url(rawKey),
  };
}

export async function decryptAnyShareBundle(
  encryptedBytes: Uint8Array,
  fragmentKey: string
): Promise<unknown> {
  if (!encryptedBytes || encryptedBytes.byteLength < 28) {
    throw new ShareLinkError("CORRUPTED_DATA", "Encrypted share payload is incomplete.");
  }
  const rawKey = decodeBase64Url(fragmentKey);
  if (rawKey.byteLength !== 32) {
    throw new ShareLinkError("INVALID_LINK", "This link is invalid or incomplete.");
  }
  const iv = encryptedBytes.slice(0, 12);
  const ciphertext = encryptedBytes.slice(12);
  try {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      rawKey.buffer as ArrayBuffer,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      cryptoKey,
      ciphertext
    );
    return JSON.parse(new TextDecoder().decode(plainBuf));
  } catch {
    throw new ShareLinkError("DECRYPT_FAILED", "This link is invalid or expired.");
  }
}

export function isSharedChatBundle(data: unknown): data is SharedChatBundle {
  if (!data || typeof data !== "object") return false;
  const obj = data as Record<string, unknown>;
  return (
    obj.v === 1 &&
    obj.kind === "chat" &&
    Array.isArray(obj.messages)
  );
}

const PUBLIC_SHARE_ORIGIN = "https://focentia.vercel.app";

export async function createChatShareLink(
  bundle: SharedChatBundle,
  accessToken: string
): Promise<{ shareId: string; url: string }> {
  const { encryptedBytes, fragmentKey } = await encryptChatShareBundle(bundle);
  const res = await fetch(resolveApiUrl("/api/study-pages/share"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/octet-stream",
      "x-share-page-count": "1",
      "x-share-expiry-days": "30",
    },
    body: encryptedBytes.buffer as ArrayBuffer,
  });
  const data = await res.json().catch(() => ({}));
  const shareId = String(data?.id || data?.shareId || "");
  if (!res.ok || !shareId) {
    throw new Error(data?.error || "Could not create share link.");
  }
  return {
    shareId,
    url: `${PUBLIC_SHARE_ORIGIN}/s/${shareId}#${fragmentKey}`,
  };
}

export async function revokeChatShareLink(
  shareId: string,
  accessToken: string
): Promise<boolean> {
  if (!shareId || !accessToken) return false;
  const res = await fetch(
    resolveApiUrl(`/api/study-pages/share/${encodeURIComponent(shareId)}`),
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  return res.ok || res.status === 404;
}
