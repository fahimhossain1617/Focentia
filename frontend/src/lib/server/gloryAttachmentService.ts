import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI } from '@google/genai';
import { PDFDocument } from 'pdf-lib';

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
const INLINE_THRESHOLD_BYTES = 3 * 1024 * 1024; // 3 MB inline, larger via Files API
const DRIVE_FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

function getGloryApiKey(): string {
  return (process.env.GLORY_GEMINI_API_KEY || '').replace(/^["']|["']$/g, '').trim();
}

function isPrivateIp(ip: string): boolean {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
    return true;
  }
  return false;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('INVALID_URL');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('HTTPS_ONLY');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('BLOCKED_INTERNAL_HOST');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('BLOCKED_INTERNAL_IP');
    return parsed;
  }
  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) throw new Error('DNS_FAILED');
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        throw new Error('BLOCKED_INTERNAL_IP');
      }
    }
  } catch (err: any) {
    if (err?.message === 'BLOCKED_INTERNAL_IP') throw err;
    throw new Error('DNS_FAILED');
  }
  return parsed;
}

export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const count = doc.getPageCount();
    if (count > 0) return count;
  } catch {
    // Fallback to regex scan if pdf-lib fails on malformed xref
  }
  try {
    const raw = Buffer.from(bytes).toString('latin1');
    const matches = raw.match(/\/Type\s*\/Page\b(?!s)/g);
    return matches ? matches.length : 1;
  } catch {
    return 1;
  }
}

export async function uploadGloryFileToGemini(params: {
  bytes: Uint8Array;
  mimeType: string;
  displayName?: string;
  maxPdfPages?: number;
}): Promise<{ fileUri: string; mimeType: string; pageCount?: number }> {
  const apiKey = getGloryApiKey();
  if (!apiKey) {
    throw new Error('NO_KEY:GLORY_GEMINI_API_KEY');
  }
  if (params.bytes.byteLength === 0 || params.bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error('BAD_FILE_SIZE');
  }
  const allowed = /^(image\/(jpeg|jpg|png|webp)|application\/pdf)$/i.test(params.mimeType);
  if (!allowed) {
    throw new Error('BAD_FILE_TYPE');
  }

  let pageCount: number | undefined;
  if (/^application\/pdf$/i.test(params.mimeType)) {
    pageCount = await countPdfPages(params.bytes);
    if (params.maxPdfPages && params.maxPdfPages > 0 && pageCount > params.maxPdfPages) {
      throw new Error(`PDF_PAGE_LIMIT:${pageCount}:${params.maxPdfPages}`);
    }
  }

  const ai = new GoogleGenAI({ apiKey });
  const copy = new Uint8Array(params.bytes.byteLength);
  copy.set(params.bytes);
  const blob = new Blob([copy.buffer], { type: params.mimeType });
  const uploaded = await ai.files.upload({
    file: blob,
    config: {
      mimeType: params.mimeType,
      displayName: (params.displayName || 'glory-attachment').slice(0, 80),
    },
  });

  if (!uploaded?.uri) {
    throw new Error('UPLOAD_FAILED');
  }
  return {
    fileUri: uploaded.uri,
    mimeType: uploaded.mimeType || params.mimeType,
    ...(pageCount !== undefined ? { pageCount } : {}),
  };
}

export function parseGoogleDriveLink(rawUrl: string): {
  valid: boolean;
  isFolder?: boolean;
  downloadUrl?: string;
  fileName?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false };
  }
  if (parsed.protocol !== 'https:') return { valid: false };
  const host = parsed.hostname.toLowerCase();
  if (host !== 'drive.google.com' && host !== 'docs.google.com') {
    return { valid: false };
  }

  if (/\/folders\//i.test(parsed.pathname)) {
    return { valid: true, isFolder: true };
  }

  const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch) {
    return {
      valid: true,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${fileMatch[1]}`,
      fileName: `drive-${fileMatch[1].slice(0, 8)}.pdf`,
    };
  }

  const idParam = parsed.searchParams.get('id');
  if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) {
    return {
      valid: true,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${idParam}`,
      fileName: `drive-${idParam.slice(0, 8)}.pdf`,
    };
  }

  const docMatch = parsed.pathname.match(/\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/);
  if (docMatch) {
    return {
      valid: true,
      downloadUrl: `https://docs.google.com/${docMatch[1]}/d/${docMatch[2]}/export?format=pdf`,
      fileName: `gdoc-${docMatch[2].slice(0, 8)}.pdf`,
    };
  }

  return { valid: false };
}

export async function fetchGoogleDriveAttachment(rawUrl: string): Promise<{
  kind: 'pdf' | 'image';
  mimeType: string;
  name: string;
  sizeBytes: number;
  inlineBase64?: string;
  fileUri?: string;
}> {
  const parsedInfo = parseGoogleDriveLink(rawUrl);
  if (!parsedInfo.valid) {
    throw new Error('INVALID_DRIVE_LINK');
  }
  if (parsedInfo.isFolder) {
    throw new Error('FOLDER_NOT_SUPPORTED');
  }

  let currentUrl = parsedInfo.downloadUrl!;
  let res: Response | null = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertSafePublicUrl(currentUrl);
    res = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(DRIVE_FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': 'Focentia-Glory/1.0' },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error('BAD_REDIRECT');
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    break;
  }

  if (!res) throw new Error('FETCH_FAILED');
  if (res.status === 401 || res.status === 403) {
    throw new Error('PRIVATE_DRIVE_FILE');
  }
  if (!res.ok) {
    throw new Error(`DRIVE_HTTP_${res.status}`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    // Google Drive returns an HTML login/confirmation page for private files
    throw new Error('PRIVATE_DRIVE_FILE');
  }

  const contentLength = Number.parseInt(res.headers.get('content-length') || '0', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_FILE_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }

  const arr = new Uint8Array(await res.arrayBuffer());
  if (arr.byteLength === 0) throw new Error('EMPTY_FILE');
  if (arr.byteLength > MAX_FILE_BYTES) throw new Error('FILE_TOO_LARGE');

  let mimeType = contentType.split(';')[0].trim();
  if (!mimeType || mimeType === 'application/octet-stream') {
    mimeType = 'application/pdf';
  }
  const isImage = /^image\/(jpeg|jpg|png|webp)$/i.test(mimeType);
  const isPdf = mimeType === 'application/pdf';
  if (!isImage && !isPdf) {
    throw new Error('UNSUPPORTED_DRIVE_TYPE');
  }

  const kind: 'pdf' | 'image' = isImage ? 'image' : 'pdf';
  const name = parsedInfo.fileName || (isImage ? 'drive-image.jpg' : 'drive-document.pdf');

  if (arr.byteLength <= INLINE_THRESHOLD_BYTES) {
    return {
      kind,
      mimeType,
      name,
      sizeBytes: arr.byteLength,
      inlineBase64: Buffer.from(arr).toString('base64'),
    };
  }

  const uploaded = await uploadGloryFileToGemini({
    bytes: arr,
    mimeType,
    displayName: name,
  });

  return {
    kind,
    mimeType: uploaded.mimeType,
    name,
    sizeBytes: arr.byteLength,
    fileUri: uploaded.fileUri,
  };
}
