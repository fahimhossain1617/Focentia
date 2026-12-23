import { resolveApiUrl } from '@/lib/backendUrl';
import { supabase } from '@/lib/supabaseClient';
import type { GloryAttachmentInput } from '@/types/glory';

async function buildUploadHeaders(lang: 'bn' | 'en', guestId?: string): Promise<Record<string, string>> {
  let token = '';
  try {
    const { data: { session } } = await supabase.auth.getSession();
    token = session?.access_token || '';
  } catch {}
  const gid =
    guestId ||
    (typeof window !== 'undefined' ? localStorage.getItem('focusforge_guest_id') || '' : '');
  const headers: Record<string, string> = { 'x-app-lang': lang };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (gid) headers['x-guest-id'] = gid;
  return headers;
}

const MAX_IMAGE_DIM = 1600;
const INLINE_THRESHOLD_BYTES = 3 * 1024 * 1024; // 3 MB
const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB

const uploadedFileUriCache = new Map<
  string,
  { fileUri: string; mimeType: string; expiresAt: number }
>();

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function getFileFingerprint(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}:${file.type}`;
}

export async function resizeImageMax1600(
  file: File,
  lang: 'bn' | 'en' = 'bn'
): Promise<GloryAttachmentInput> {
  if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
    throw new Error(
      lang === 'en'
        ? 'Only JPG, PNG, and WebP images are supported.'
        : 'শুধু JPG, PNG এবং WebP ছবি সাপোর্ট করে।'
    );
  }

  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
      el.src = imageUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(srcW, srcH, 1));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('CANVAS_UNAVAILABLE');
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outMime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
    let dataUrl = canvas.toDataURL(outMime, 0.84);
    let base64 = dataUrl.split(',')[1] || '';
    let approxBytes = Math.floor((base64.length * 3) / 4);

    if (approxBytes > INLINE_THRESHOLD_BYTES) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.68);
      base64 = dataUrl.split(',')[1] || '';
      approxBytes = Math.floor((base64.length * 3) / 4);
    }

    if (approxBytes > INLINE_THRESHOLD_BYTES) {
      throw new Error(
        lang === 'en'
          ? 'Image is still larger than 3 MB after resizing.'
          : 'ছবিটি ছোট করার পরও ৩ MB-এর বেশি।'
      );
    }

    return {
      kind: 'image',
      mimeType: outMime,
      name: file.name,
      inlineBase64: base64,
      sizeBytes: approxBytes,
    };
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export async function preparePdfAttachment(
  file: File,
  options?: { lang?: 'bn' | 'en'; guestId?: string }
): Promise<GloryAttachmentInput> {
  const lang = options?.lang || 'bn';
  if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    throw new Error(
      lang === 'en' ? 'Please select a valid PDF file.' : 'অনুগ্রহ করে একটি সঠিক PDF ফাইল বেছে নাও।'
    );
  }
  if (file.size === 0 || file.size > MAX_PDF_BYTES) {
    throw new Error(
      lang === 'en'
        ? 'PDF must be between 1 byte and 15 MB.'
        : 'PDF ফাইলের সাইজ ১ বাইট থেকে ১৫ MB-এর মধ্যে হতে হবে।'
    );
  }

  // Small PDFs (<= 3 MB): send inline base64 directly.
  if (file.size <= INLINE_THRESHOLD_BYTES) {
    const buffer = await file.arrayBuffer();
    return {
      kind: 'pdf',
      mimeType: 'application/pdf',
      name: file.name,
      inlineBase64: arrayBufferToBase64(buffer),
      sizeBytes: file.size,
    };
  }

  // Larger PDFs (> 3 MB): reuse cached Gemini Files API URI if still valid.
  const fp = getFileFingerprint(file);
  const cached = uploadedFileUriCache.get(fp);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      kind: 'pdf',
      mimeType: cached.mimeType,
      name: file.name,
      fileUri: cached.fileUri,
      sizeBytes: file.size,
    };
  }

  const headers = await buildUploadHeaders(lang, options?.guestId);

  const form = new FormData();
  form.append('file', file);

  const res = await fetch(resolveApiUrl('/api/glory/upload'), {
    method: 'POST',
    headers,
    body: form,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.fileUri) {
    throw new Error(
      payload?.error ||
        (lang === 'en' ? 'Failed to upload large PDF.' : 'বড় PDF আপলোড করা যায়নি।')
    );
  }

  uploadedFileUriCache.set(fp, {
    fileUri: payload.fileUri,
    mimeType: payload.mimeType || 'application/pdf',
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  });

  return {
    kind: 'pdf',
    mimeType: payload.mimeType || 'application/pdf',
    name: file.name,
    fileUri: payload.fileUri,
    sizeBytes: file.size,
  };
}

export async function fetchDriveLinkAttachment(
  url: string,
  options?: { lang?: 'bn' | 'en'; guestId?: string }
): Promise<GloryAttachmentInput> {
  const lang = options?.lang || 'bn';
  const baseHeaders = await buildUploadHeaders(lang, options?.guestId);
  const headers: Record<string, string> = {
    ...baseHeaders,
    'Content-Type': 'application/json',
  };

  const res = await fetch(resolveApiUrl('/api/glory/drive-fetch'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ url: url.trim() }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || (!payload?.inlineBase64 && !payload?.fileUri)) {
    throw new Error(
      payload?.error ||
        (lang === 'en'
          ? 'Could not load Google Drive link.'
          : 'Google Drive লিংকটি লোড করা যায়নি।')
    );
  }

  return {
    kind: payload.kind === 'image' ? 'image' : 'drive',
    mimeType: payload.mimeType || 'application/pdf',
    name: payload.name || 'Google Drive file',
    inlineBase64: payload.inlineBase64,
    fileUri: payload.fileUri,
    sizeBytes: payload.sizeBytes,
  };
}
