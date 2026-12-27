/**
 * Client-side lecture audio upload helper for Glory AI.
 * Validates lecture audio files and uploads via Gemini Files API (/api/glory/upload)
 * using XMLHttpRequest to emit real upload progress (0..100).
 * Browser / Capacitor static export safe (zero node:* imports).
 */

import { resolveApiUrl } from '@/lib/backendUrl';
import { supabase } from '@/lib/supabaseClient';
import type { GloryAttachmentInput } from '@/types/glory';

const MAX_VERCEL_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB safe ceiling on Vercel serverless
const GEMINI_FILE_TTL_MS = 47 * 60 * 60 * 1000; // 47 hours

export const SUPPORTED_AUDIO_EXTENSIONS = [
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.webm',
  '.aac',
  '.flac',
] as const;

const EXTENSION_TO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.webm': 'audio/webm',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
};

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/ogg',
  'audio/opus',
  'audio/webm',
  'audio/aac',
  'audio/x-aac',
  'audio/flac',
  'audio/x-flac',
]);

// Owner-scoped cache to prevent cross-account reuse (cleared on logout/switch)
const ownerScopedAudioCache = new Map<
  string,
  { fileUri: string; mimeType: string; expiresAt: number }
>();

export function clearAudioUploadCache(): void {
  ownerScopedAudioCache.clear();
}

export interface LectureAudioUploadOptions {
  lang?: 'bn' | 'en';
  guestId?: string;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}

export interface AudioValidationResult {
  valid: boolean;
  mimeType?: string;
  error?: string;
}

function getFileExtension(name: string): string {
  const lower = (name || '').toLowerCase().trim();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 ? lower.slice(dot) : '';
}

function normalizeAudioMime(file: File): string | null {
  const rawMime = (file.type || '').toLowerCase().split(';')[0].trim();
  const ext = getFileExtension(file.name);

  if (ALLOWED_AUDIO_MIMES.has(rawMime)) {
    return rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime;
  }
  // Browser MediaRecorder often tags audio-only webm blobs as video/webm
  if (rawMime === 'video/webm' && ext === '.webm') {
    return 'audio/webm';
  }
  if (!rawMime && ext in EXTENSION_TO_MIME) {
    return EXTENSION_TO_MIME[ext];
  }
  if (ext in EXTENSION_TO_MIME && rawMime === 'application/octet-stream') {
    return EXTENSION_TO_MIME[ext];
  }
  return null;
}

export function validateLectureAudioFile(
  file: File,
  lang: 'bn' | 'en' = 'bn'
): AudioValidationResult {
  if (!file || typeof file.size !== 'number') {
    return {
      valid: false,
      error:
        lang === 'en'
          ? 'Please select a valid audio file.'
          : 'অনুগ্রহ করে একটি সঠিক অডিও ফাইল বেছে নাও।',
    };
  }

  const ext = getFileExtension(file.name);
  const extSupported = (SUPPORTED_AUDIO_EXTENSIONS as readonly string[]).includes(ext);
  const mimeType = normalizeAudioMime(file);

  if (!mimeType || (ext && !extSupported)) {
    return {
      valid: false,
      error:
        lang === 'en'
          ? 'Only .mp3, .wav, .m4a, .ogg, .webm, .aac, and .flac audio files are supported.'
          : 'শুধু .mp3, .wav, .m4a, .ogg, .webm, .aac এবং .flac অডিও ফাইল সাপোর্ট করে।',
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error:
        lang === 'en' ? 'The selected audio file is empty.' : 'নির্বাচিত অডিও ফাইলটি খালি।',
    };
  }

  if (file.size > MAX_VERCEL_AUDIO_BYTES) {
    return {
      valid: false,
      error:
        lang === 'en'
          ? 'Audio files larger than 4 MB cannot be uploaded directly right now. Please trim or compress the recording below 4 MB.'
          : '৪ MB-এর বড় অডিও ফাইল সরাসরি আপলোড করা যাবে না। অনুগ্রহ করে রেকর্ডিংটি ৪ MB-এর নিচে ছোট বা কম্প্রেস করে দাও।',
    };
  }

  return { valid: true, mimeType };
}

async function resolveUploadAuthContext(
  lang: 'bn' | 'en',
  guestId?: string
): Promise<{ headers: Record<string, string>; ownerScope: string }> {
  let token = '';
  let userId = '';
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    token = session?.access_token || '';
    userId = session?.user?.id || '';
  } catch {
    // Fallback to guest header when auth session is unavailable
  }

  const resolvedGuestId =
    guestId ||
    (typeof window !== 'undefined' ? localStorage.getItem('focusforge_guest_id') || '' : '');

  const headers: Record<string, string> = { 'x-app-lang': lang };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (resolvedGuestId) headers['x-guest-id'] = resolvedGuestId;

  const ownerScope = userId ? `user:${userId}` : resolvedGuestId ? `guest:${resolvedGuestId}` : '';
  return { headers, ownerScope };
}

function createAttachmentId(): string {
  return `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function buildCacheKey(ownerScope: string, file: File): string {
  return `${ownerScope}|${file.name}:${file.size}:${file.lastModified}:${file.type}`;
}

export async function prepareLectureAudioAttachment(
  file: File,
  options?: LectureAudioUploadOptions
): Promise<GloryAttachmentInput> {
  const lang = options?.lang || 'bn';
  const validation = validateLectureAudioFile(file, lang);
  if (!validation.valid || !validation.mimeType) {
    throw new Error(
      validation.error ||
        (lang === 'en' ? 'Invalid audio file.' : 'অডিও ফাইলটি সঠিক নয়।')
    );
  }

  const mimeType = validation.mimeType;
  const { headers, ownerScope } = await resolveUploadAuthContext(lang, options?.guestId);

  if (options?.signal?.aborted) {
    throw new Error(lang === 'en' ? 'Upload cancelled.' : 'আপলোড বাতিল করা হয়েছে।');
  }

  // Reuse cached Gemini Files API URI only for the exact same owner scope
  if (ownerScope) {
    const cacheKey = buildCacheKey(ownerScope, file);
    const cached = ownerScopedAudioCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      options?.onProgress?.(100);
      return {
        id: createAttachmentId(),
        kind: 'audio',
        mimeType: cached.mimeType,
        name: file.name,
        fileUri: cached.fileUri,
        expiresAt: cached.expiresAt,
        sizeBytes: file.size,
      };
    }
  }

  const formData = new FormData();
  const uploadFile =
    file.type === mimeType ? file : new File([file], file.name, { type: mimeType });
  formData.append('file', uploadFile);

  const uploadUrl = resolveApiUrl('/api/glory/upload');

  const payload = await new Promise<{ fileUri?: string; mimeType?: string; error?: string }>(
    (resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', uploadUrl, true);

      for (const [key, value] of Object.entries(headers)) {
        xhr.setRequestHeader(key, value);
      }

      const handleAbort = () => {
        xhr.abort();
      };

      if (options?.signal) {
        options.signal.addEventListener('abort', handleAbort, { once: true });
      }

      const cleanup = () => {
        if (options?.signal) {
          options.signal.removeEventListener('abort', handleAbort);
        }
      };

      xhr.upload.onprogress = (event: ProgressEvent<EventTarget>) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.max(0, Math.min(100, Math.round((event.loaded / event.total) * 100)));
          options?.onProgress?.(pct);
        }
      };

      xhr.onload = () => {
        cleanup();
        let parsed: { fileUri?: string; mimeType?: string; error?: string } = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}');
        } catch {
          parsed = {};
        }

        if (xhr.status >= 200 && xhr.status < 300 && parsed.fileUri) {
          options?.onProgress?.(100);
          resolve(parsed);
          return;
        }

        reject(
          new Error(
            parsed.error ||
              (lang === 'en' ? 'Failed to upload lecture audio.' : 'লেকচার অডিও আপলোড করা যায়নি।')
          )
        );
      };

      xhr.onerror = () => {
        cleanup();
        reject(
          new Error(
            lang === 'en'
              ? 'Network error while uploading lecture audio.'
              : 'লেকচার অডিও আপলোডের সময় নেটওয়ার্ক সমস্যা হয়েছে।'
          )
        );
      };

      xhr.onabort = () => {
        cleanup();
        reject(new Error(lang === 'en' ? 'Upload cancelled.' : 'আপলোড বাতিল করা হয়েছে।'));
      };

      options?.onProgress?.(0);
      xhr.send(formData);
    }
  );

  const fileUri = payload.fileUri as string;
  const resolvedMime = payload.mimeType || mimeType;
  const expiresAt = Date.now() + GEMINI_FILE_TTL_MS;

  if (ownerScope) {
    ownerScopedAudioCache.set(buildCacheKey(ownerScope, file), {
      fileUri,
      mimeType: resolvedMime,
      expiresAt,
    });
  }

  return {
    id: createAttachmentId(),
    kind: 'audio',
    mimeType: resolvedMime,
    name: file.name,
    fileUri,
    expiresAt,
    sizeBytes: file.size,
  };
}
