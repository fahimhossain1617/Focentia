import { validateYouTubeSingleVideo } from './youtubeValidator';
import type { GloryComposerAttachment } from '@/types/glory';

export interface ComposerLinkChipResult {
  ok: boolean;
  duplicate?: boolean;
  chip?: GloryComposerAttachment;
  warning?: string;
  error?: string;
}

export interface ExtractSupportedUrlsResult {
  addedChips: GloryComposerAttachment[];
  driveChipsToHydrate: GloryComposerAttachment[];
  remainingText: string;
  warnings: string[];
}

const ALLOWED_DRIVE_HOSTS = new Set(['drive.google.com', 'docs.google.com']);

const TRAILING_PUNCT_RE = /[.,;:!?)]+$/;

// Single unified regex to scan Drive/Docs and YouTube URLs without overlapping matches.
const SUPPORTED_URL_SCAN_RE =
  /(?:https?:\/\/(?:drive|docs)\.google\.com\/[^\s<>()]+|(?:^|(?<=[\s<(]))(?:drive|docs)\.google\.com\/[^\s<>()]+|https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^\s<>()]+|shorts\/[^\s<>()]+)|youtu\.be\/[^\s<>()]+)|(?:^|(?<=[\s<(]))(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^\s<>()]+|shorts\/[^\s<>()]+)|youtu\.be\/[^\s<>()]+))/gi;

function isDriveHostUrl(raw: string): boolean {
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      ALLOWED_DRIVE_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

function normalizeDriveUrl(rawUrl: string): URL | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (!ALLOWED_DRIVE_HOSTS.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function deriveDriveChipName(parsed: URL): string {
  const host = parsed.hostname.toLowerCase();
  const prefix = host === 'docs.google.com' ? 'Docs' : 'Drive';
  const pathname = parsed.pathname.replace(/\/+$/, '');

  const dMatch = pathname.match(/\/d\/([a-zA-Z0-9_-]+)/);
  const folderMatch = pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  const idParam = parsed.searchParams.get('id')?.trim();

  let token = dMatch?.[1] || folderMatch?.[1] || idParam || '';

  if (!token) {
    const ignored = new Set(['view', 'edit', 'sharing', 'preview', 'copy', 'open', 'drive', 'file', 'folders', 'u']);
    const segments = pathname.split('/').filter(Boolean);
    for (let i = segments.length - 1; i >= 0; i--) {
      const seg = segments[i];
      if (seg && !ignored.has(seg.toLowerCase())) {
        token = seg;
        break;
      }
    }
  }

  if (!token) {
    return `${prefix} file`;
  }

  const maxTokenLen = Math.max(4, 24 - `${prefix} · `.length);
  const shortToken = token.length > maxTokenLen ? token.slice(0, maxTokenLen) : token;
  return `${prefix} · ${shortToken}`.slice(0, 24);
}

function makeChipId(prefix: 'yt' | 'drv'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function stripTrailingPunctuation(raw: string): { url: string; trailing: string } {
  const match = raw.match(TRAILING_PUNCT_RE);
  if (!match) return { url: raw, trailing: '' };
  const trailing = match[0];
  return {
    url: raw.slice(0, raw.length - trailing.length),
    trailing,
  };
}

export function createYouTubeChip(
  rawUrl: string,
  existing: GloryComposerAttachment[],
  lang: 'bn' | 'en' = 'en'
): ComposerLinkChipResult {
  const check = validateYouTubeSingleVideo(rawUrl, lang);
  if (!check.valid || !check.canonicalUrl || !check.videoId) {
    return {
      ok: false,
      error:
        check.error ||
        (lang === 'bn'
          ? 'অনুগ্রহ করে একটি সঠিক YouTube ভিডিও লিংক দাও।'
          : 'Please enter a valid YouTube video URL.'),
    };
  }

  const canonicalUrl = check.canonicalUrl;
  const isDuplicate = existing.some(
    (a) => a.url === canonicalUrl || a.payload?.youtubeUrl === canonicalUrl
  );
  if (isDuplicate) {
    return {
      ok: true,
      duplicate: true,
      chip: undefined,
      warning: check.warning,
    };
  }

  const id = makeChipId('yt');
  const name = `YouTube · ${check.videoId}`;
  const chip: GloryComposerAttachment = {
    id,
    kind: 'youtube',
    name,
    size: 0,
    mime: 'video/*',
    url: canonicalUrl,
    payload: {
      id,
      kind: 'youtube',
      mimeType: 'video/*',
      name,
      youtubeUrl: canonicalUrl,
    },
  };

  return {
    ok: true,
    duplicate: false,
    warning: check.warning,
    chip,
  };
}

export function createDriveChip(
  rawUrl: string,
  existing: GloryComposerAttachment[],
  lang: 'bn' | 'en' = 'en'
): ComposerLinkChipResult {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return {
      ok: false,
      error:
        lang === 'bn'
          ? 'অনুগ্রহ করে একটি Google Drive বা Docs লিংক দাও।'
          : 'Please enter a Google Drive or Docs URL.',
    };
  }

  const parsed = normalizeDriveUrl(rawUrl);
  if (!parsed) {
    return {
      ok: false,
      error:
        lang === 'bn'
          ? 'শুধু drive.google.com বা docs.google.com লিংক সাপোর্ট করে।'
          : 'Only drive.google.com or docs.google.com links are supported.',
    };
  }

  const normalizedUrl = parsed.toString();
  const isDuplicate = existing.some(
    (a) => a.url === normalizedUrl || a.payload?.textContent === normalizedUrl
  );
  if (isDuplicate) {
    return {
      ok: true,
      duplicate: true,
      chip: undefined,
    };
  }

  const id = makeChipId('drv');
  const name = deriveDriveChipName(parsed);
  const chip: GloryComposerAttachment = {
    id,
    kind: 'drive',
    name,
    size: 0,
    mime: 'text/plain',
    url: normalizedUrl,
    loading: true,
    payload: {
      id,
      kind: 'drive',
      mimeType: 'text/plain',
      name,
      textContent: normalizedUrl,
    },
  };

  return {
    ok: true,
    duplicate: false,
    chip,
  };
}

export function extractSupportedUrlsFromPaste(
  pastedText: string,
  existing: GloryComposerAttachment[],
  lang: 'bn' | 'en' = 'en'
): ExtractSupportedUrlsResult {
  const addedChips: GloryComposerAttachment[] = [];
  const driveChipsToHydrate: GloryComposerAttachment[] = [];
  const warnings: string[] = [];

  if (!pastedText) {
    return { addedChips, driveChipsToHydrate, remainingText: '', warnings };
  }

  const seenAttachments: GloryComposerAttachment[] = [...existing];
  SUPPORTED_URL_SCAN_RE.lastIndex = 0;

  const replaced = pastedText.replace(SUPPORTED_URL_SCAN_RE, (fullMatch) => {
    const { url, trailing } = stripTrailingPunctuation(fullMatch);
    if (!url) return fullMatch;

    const result = isDriveHostUrl(url)
      ? createDriveChip(url, seenAttachments, lang)
      : createYouTubeChip(url, seenAttachments, lang);

    if (!result.ok) {
      if (result.error && !warnings.includes(result.error)) {
        warnings.push(result.error);
      }
      return fullMatch;
    }

    if (result.warning && !warnings.includes(result.warning)) {
      warnings.push(result.warning);
    }

    if (result.chip) {
      addedChips.push(result.chip);
      seenAttachments.push(result.chip);
      if (result.chip.kind === 'drive') {
        driveChipsToHydrate.push(result.chip);
      }
    }

    // Remove recognized valid URL (new chip or exact duplicate), keep trailing punctuation only if needed
    return trailing;
  });

  const remainingText = replaced
    .replace(/[ \t]+(\n)/g, '$1')
    .replace(/(\n)[ \t]+/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[\s.,;:]+(?=\s*$)/, '')
    .trim();

  return {
    addedChips,
    driveChipsToHydrate,
    remainingText,
    warnings,
  };
}
