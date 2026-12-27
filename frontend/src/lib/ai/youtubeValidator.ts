/**
 * YouTube single-video URL validator for Glory AI learning workflows.
 * Strictly allows single public YouTube video URLs and rejects playlists or non-YouTube domains.
 * Browser / Capacitor static export safe (zero node:* imports).
 */

export interface YouTubeValidationResult {
  valid: boolean;
  videoId?: string;
  canonicalUrl?: string;
  strippedPlaylist?: boolean;
  warning?: string;
  error?: string;
}

const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

function getMessages(lang: 'bn' | 'en') {
  if (lang === 'en') {
    return {
      empty: 'Please enter a YouTube video link.',
      invalidUrl: 'Please enter a valid YouTube video URL.',
      unsupportedDomain: 'Only public YouTube video links are supported.',
      playlistRejected: 'Only a single public YouTube video is supported, not playlists',
      invalidId: 'Could not find a valid 11-character YouTube video ID in this link.',
      strippedPlaylist:
        'Playlist parameter was removed. Only this single video will be analyzed.',
    };
  }
  return {
    empty: 'অনুগ্রহ করে একটি YouTube ভিডিও লিংক দাও।',
    invalidUrl: 'অনুগ্রহ করে একটি সঠিক YouTube ভিডিও লিংক দাও।',
    unsupportedDomain: 'শুধু পাবলিক YouTube ভিডিও লিংক সাপোর্ট করে।',
    playlistRejected: 'শুধু একটি একক পাবলিক YouTube ভিডিও সাপোর্ট করে, প্লেলিস্ট নয়',
    invalidId: 'এই লিংকে সঠিক ১১ অক্ষরের YouTube ভিডিও আইডি পাওয়া যায়নি।',
    strippedPlaylist:
      'লিংক থেকে প্লেলিস্ট অংশ বাদ দেওয়া হয়েছে। শুধু এই একক ভিডিওটি বিশ্লেষণ করা হবে।',
  };
}

function parseCandidateUrl(rawUrl: string): URL | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Allow users to paste domain-prefixed links without scheme (e.g. youtu.be/abc...)
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function validateYouTubeSingleVideo(
  rawUrl: string,
  lang: 'bn' | 'en' = 'bn'
): YouTubeValidationResult {
  const msg = getMessages(lang);
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, error: msg.empty };
  }

  const parsed = parseCandidateUrl(rawUrl);
  if (!parsed) {
    return { valid: false, error: msg.invalidUrl };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return { valid: false, error: msg.unsupportedDomain };
  }

  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  const hasPlaylistParam = parsed.searchParams.has('list');

  // Strictly reject playlist-only routes
  if (pathname === '/playlist' || pathname.startsWith('/playlist/')) {
    return { valid: false, error: msg.playlistRejected };
  }

  let rawVideoId: string | null = null;

  if (host === 'youtu.be') {
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length === 1) {
      rawVideoId = segments[0];
    }
  } else if (pathname === '/watch') {
    rawVideoId = parsed.searchParams.get('v');
  } else if (pathname.startsWith('/shorts/')) {
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length >= 2) {
      rawVideoId = segments[1];
    }
  } else if (pathname.startsWith('/live/')) {
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length >= 2) {
      rawVideoId = segments[1];
    }
  }

  if (!rawVideoId) {
    if (hasPlaylistParam) {
      return { valid: false, error: msg.playlistRejected };
    }
    return { valid: false, error: msg.invalidId };
  }

  const videoId = rawVideoId.trim();
  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) {
    return { valid: false, error: msg.invalidId };
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  if (hasPlaylistParam) {
    return {
      valid: true,
      videoId,
      canonicalUrl,
      strippedPlaylist: true,
      warning: msg.strippedPlaylist,
    };
  }

  return {
    valid: true,
    videoId,
    canonicalUrl,
    strippedPlaylist: false,
  };
}
