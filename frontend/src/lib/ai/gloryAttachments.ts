import { PDFDocument } from 'pdf-lib';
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
const MAX_VERCEL_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB Vercel serverless safe body ceiling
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
  options?: { lang?: 'bn' | 'en'; guestId?: string; maxPdfPages?: number }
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
  if (file.size > MAX_VERCEL_UPLOAD_BYTES) {
    throw new Error(
      lang === 'en'
        ? 'PDFs larger than 4 MB cannot be uploaded directly. Please use a PDF under 4 MB or share a Google Drive link.'
        : 'ওয়েব/অ্যাপ আপলোডে ৪ MB-এর বেশি PDF সরাসরি পাঠানো যায় না। অনুগ্রহ করে ৪ MB-এর ছোট PDF দাও অথবা Google Drive লিংক শেয়ার করো।'
    );
  }

  // Count PDF pages on-device before uploading
  let pageCount = 1;
  try {
    const buffer = await file.arrayBuffer();
    const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
    pageCount = Math.max(1, doc.getPageCount());
  } catch {
    // Let server count if client pdf-lib cannot parse
  }

  if (options?.maxPdfPages && options.maxPdfPages > 0 && pageCount > options.maxPdfPages) {
    throw new Error(
      lang === 'en'
        ? `Guests can upload PDFs up to ${options.maxPdfPages} pages (this file has ${pageCount} pages). Log in for unlimited pages.`
        : `গেস্ট হিসেবে সর্বোচ্চ ${options.maxPdfPages} পৃষ্ঠার PDF দেওয়া যায় (তোমার ফাইলে ${pageCount} পৃষ্ঠা আছে)। আরও বড় PDF-এর জন্য লগইন করো।`
    );
  }

  // Reuse cached Gemini Files API URI if still valid (47h TTL)
  const fp = getFileFingerprint(file);
  const cached = uploadedFileUriCache.get(fp);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      kind: 'pdf',
      mimeType: cached.mimeType,
      name: file.name,
      fileUri: cached.fileUri,
      expiresAt: cached.expiresAt,
      pageCount,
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
        (lang === 'en' ? 'Failed to upload PDF.' : 'PDF আপলোড করা যায়নি।')
    );
  }

  const expiresAt = Date.now() + 47 * 60 * 60 * 1000;
  uploadedFileUriCache.set(fp, {
    fileUri: payload.fileUri,
    mimeType: payload.mimeType || 'application/pdf',
    expiresAt,
  });

  return {
    kind: 'pdf',
    mimeType: payload.mimeType || 'application/pdf',
    name: file.name,
    fileUri: payload.fileUri,
    expiresAt,
    pageCount: typeof payload.pageCount === 'number' ? payload.pageCount : pageCount,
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
