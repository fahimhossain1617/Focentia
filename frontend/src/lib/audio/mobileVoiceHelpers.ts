/**
 * Shared mobile-safe audio capture, MediaRecorder fallback, AudioContext unlock,
 * upload metadata, and error classification helpers for Android WebView + Desktop.
 */

export type ClassifiedVoiceError =
  | 'permission'
  | 'no_device'
  | 'busy'
  | 'unsupported'
  | 'recorder';

export const ANDROID_COMPATIBLE_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/3gpp',
  'audio/aac',
] as const;

const CONSTRAINT_RETRYABLE_NAMES = new Set([
  'OverconstrainedError',
  'ConstraintNotSatisfiedError',
  'NotSupportedError',
  'TypeError',
]);

const NON_RETRYABLE_MIC_NAMES = new Set([
  'NotAllowedError',
  'PermissionDeniedError',
  'SecurityError',
  'NotFoundError',
  'DevicesNotFoundError',
  'NotReadableError',
  'TrackStartError',
]);

function getErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    return String((err as { name?: unknown }).name || '');
  }
  return '';
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message?: unknown }).message || '');
  }
  return String(err || '');
}

export function classifyVoiceError(err: unknown): ClassifiedVoiceError {
  const name = getErrorName(err);
  const msg = getErrorMessage(err);

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    /permission\s*denied|not\s*allowed/i.test(msg)
  ) {
    return 'permission';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'no_device';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'busy';
  }
  if (
    name === 'NotSupportedError' ||
    name === 'OverconstrainedError' ||
    name === 'ConstraintNotSatisfiedError' ||
    name === 'MEDIA_DEVICES_UNSUPPORTED' ||
    /MEDIA_DEVICES_UNSUPPORTED|not\s*supported/i.test(msg)
  ) {
    return 'unsupported';
  }
  if (
    name === 'InvalidStateError' ||
    name === 'RECORDER_START_FAILED' ||
    /MediaRecorder|recorder|empty_blob/i.test(msg)
  ) {
    return 'recorder';
  }
  return 'recorder';
}

export async function getAudioStreamWithFallback(options?: {
  noiseSuppression?: boolean;
}): Promise<MediaStream> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    const err = new Error('MEDIA_DEVICES_UNSUPPORTED: navigator.mediaDevices.getUserMedia is unavailable');
    err.name = 'NotSupportedError';
    throw err;
  }

  const ns = typeof options?.noiseSuppression === 'boolean' ? options.noiseSuppression : true;
  const attempts: MediaStreamConstraints[] = [
    {
      audio: {
        echoCancellation: true,
        noiseSuppression: ns,
        autoGainControl: true,
        channelCount: { ideal: 1 },
        sampleRate: { ideal: 16000 },
      },
      video: false,
    },
    {
      audio: {
        echoCancellation: true,
        noiseSuppression: ns,
      },
      video: false,
    },
    {
      audio: true,
      video: false,
    },
  ];

  let lastErr: unknown = null;
  for (let i = 0; i < attempts.length; i += 1) {
    try {
      return await navigator.mediaDevices.getUserMedia(attempts[i]);
    } catch (err) {
      lastErr = err;
      const errName = getErrorName(err);
      if (NON_RETRYABLE_MIC_NAMES.has(errName)) {
        throw err;
      }
      const isLast = i === attempts.length - 1;
      if (isLast || !CONSTRAINT_RETRYABLE_NAMES.has(errName)) {
        throw err;
      }
      console.warn('[mobileVoice] getUserMedia constraint fallback', {
        attempt: i + 1,
        errName,
      });
    }
  }

  throw lastErr;
}

export function pickSupportedAudioMimeType(
  preferredMimeTypes: readonly string[] = ANDROID_COMPATIBLE_MIME_TYPES
): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return '';
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  for (const mime of preferredMimeTypes) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore probe error and try next MIME type
    }
  }
  return '';
}

export function createMediaRecorderWithFallback(
  stream: MediaStream,
  preferredMimeTypes: readonly string[] = ANDROID_COMPATIBLE_MIME_TYPES,
  audioBitsPerSecond = 28_000
): { recorder: MediaRecorder; mimeType: string } {
  if (typeof MediaRecorder === 'undefined') {
    const err = new Error('MediaRecorder is unavailable in this WebView');
    err.name = 'NotSupportedError';
    throw err;
  }

  const preferredMime = pickSupportedAudioMimeType(preferredMimeTypes);
  const candidates: Array<MediaRecorderOptions | undefined> = [];

  if (preferredMime) {
    candidates.push({ mimeType: preferredMime, audioBitsPerSecond });
    candidates.push({ mimeType: preferredMime });
  }
  candidates.push({ audioBitsPerSecond });
  candidates.push(undefined);

  let lastErr: unknown = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const opts = candidates[i];
    try {
      const recorder = opts ? new MediaRecorder(stream, opts) : new MediaRecorder(stream);
      const mimeType = recorder.mimeType || preferredMime || 'audio/webm';
      return { recorder, mimeType };
    } catch (err) {
      lastErr = err;
      console.warn('[mobileVoice] MediaRecorder option fallback', {
        attempt: i + 1,
        opts: opts || 'default',
        errName: getErrorName(err),
      });
    }
  }

  const finalErr = new Error(
    `RECORDER_START_FAILED: ${getErrorName(lastErr) || 'Error'} ${getErrorMessage(lastErr)}`.trim()
  );
  finalErr.name = getErrorName(lastErr) || 'RECORDER_START_FAILED';
  throw finalErr;
}

export function getOrCreateUnlockedAudioContext(existing?: AudioContext | null): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (existing && existing.state !== 'closed') {
      void tryResumeAudioContext(existing);
      return existing;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    void tryResumeAudioContext(ctx);
    return ctx;
  } catch {
    return null;
  }
}

export async function tryResumeAudioContext(ctx?: AudioContext | null): Promise<boolean> {
  if (!ctx || ctx.state === 'closed') return false;
  if (ctx.state === 'running') return true;
  try {
    await ctx.resume();
    return (ctx.state as string) === 'running';
  } catch {
    return false;
  }
}

export interface AudioUploadMeta {
  valid: boolean;
  size: number;
  mimeType: string;
  baseMime: string;
  ext: string;
  fileName: string;
}

export function extensionForAudioMime(mime: string): string {
  const base = (mime || '').split(';')[0].trim().toLowerCase();
  if (base.includes('3gpp') || base.includes('3gp')) return '3gp';
  if (base.includes('ogg') || base.includes('opus')) return 'ogg';
  if (base === 'audio/mp4') return 'mp4';
  if (base.includes('m4a')) return 'm4a';
  if (base.includes('aac')) return 'aac';
  if (base.includes('wav')) return 'wav';
  if (base.includes('mpeg') || base.includes('mp3')) return 'mp3';
  if (base.includes('flac')) return 'flac';
  return 'webm';
}

export function buildAudioUploadMeta(
  blob: Blob,
  recorderMimeType?: string,
  filePrefix = 'voice'
): AudioUploadMeta {
  const rawMime = (blob.type || recorderMimeType || 'audio/webm').trim();
  const baseMime = (rawMime.split(';')[0].trim().toLowerCase() || 'audio/webm').replace(
    /^video\/(webm|mp4)$/i,
    'audio/$1'
  );
  const ext = extensionForAudioMime(baseMime);
  const size = typeof blob.size === 'number' ? blob.size : 0;
  return {
    valid: size > 0,
    size,
    mimeType: rawMime || baseMime,
    baseMime,
    ext,
    fileName: `${filePrefix}.${ext}`,
  };
}
