"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { backNavigationStack } from '@/lib/backNavigationStack';
import {
  buildAudioUploadMeta,
  classifyVoiceError,
  createMediaRecorderWithFallback,
  getAudioStreamWithFallback,
  getOrCreateUnlockedAudioContext,
  tryResumeAudioContext,
} from '@/lib/audio/mobileVoiceHelpers';
import { resolveApiUrl } from '@/lib/backendUrl';
import { getOrCreateGuestId } from '@/lib/guestId';
import { supabase } from '@/lib/supabaseClient';

export type GloryVoiceState = 'idle' | 'starting' | 'listening' | 'transcribing' | 'error';

export interface GloryTranscriptMeta {
  detectedLanguage?: string;
  fallbackUsed?: boolean;
  isSilence?: boolean;
  modelId?: string;
}

export interface GloryVoiceTiming {
  stopToBlobMs: number;
  uploadMs: number;
  modelReplyMs: number;
  replyToShownMs: number;
  totalMs: number;
  audioBytes: number;
  mimeType: string;
  durationSec: number;
  modelId?: string;
}

export interface UseGloryVoiceOptions {
  lang?: 'bn' | 'en';
  getSharedAudioContext?: () => AudioContext | null;
  onTranscript: (text: string, meta?: GloryTranscriptMeta) => void;
  onError?: (message: string) => void;
}

export interface UseGloryVoiceReturn {
  voiceState: GloryVoiceState;
  analyser: AnalyserNode | null;
  elapsedSec: number;
  error: string | null;
  canRetry: boolean;
  isSupported: boolean;
  lastTiming: GloryVoiceTiming | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  cancel: () => void;
  retry: () => Promise<void>;
  dismissError: () => void;
}

interface PendingAudioUpload {
  blob: Blob;
  mimeType: string;
  fileName: string;
  durationSec: number;
}

interface VoiceTimingMarks {
  tStopPressed: number;
  tBlobReady: number;
}

interface GloryTranscribeResponse {
  text?: string;
  detectedLanguage?: string;
  fallbackUsed?: boolean;
  isSilence?: boolean;
  modelId?: string;
  modelLatencyMs?: number;
  error?: string;
}

export const MAX_RECORDING_SECONDS = 180;
const RECORDER_STOP_FALLBACK_MS = 1200;
const MIN_UPLOAD_TIMEOUT_MS = 25_000;
const MAX_CLIENT_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB
const AUDIO_BITRATE_BPS = 28_000; // Mono Opus 24–28 kbps (~210 KB/min, ~630 KB for 3 min)

function computeClientUploadTimeoutMs(durationSec: number): number {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  return Math.max(MIN_UPLOAD_TIMEOUT_MS, Math.round((20 + safeDuration * 0.25) * 1000));
}

function toBanglaDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function getMicPermissionError(err: unknown, isEn: boolean): string {
  const kind = classifyVoiceError(err);
  if (kind === 'permission') {
    return isEn
      ? 'Microphone permission denied. Please allow mic access in settings.'
      : 'মাইক্রোফোন ব্যবহারের অনুমতি পাওয়া যায়নি। সেটিংস থেকে মাইক অনুমতি দাও।';
  }
  if (kind === 'no_device') {
    return isEn
      ? 'No microphone was found on this device.'
      : 'এই ডিভাইসে কোনো মাইক্রোফোন পাওয়া যায়নি।';
  }
  if (kind === 'busy') {
    return isEn
      ? 'Microphone is busy in another app. Close it and try again.'
      : 'মাইক্রোফোন অন্য কোনো অ্যাপে ব্যবহৃত হচ্ছে। সেটি বন্ধ করে আবার চেষ্টা করো।';
  }
  if (kind === 'unsupported') {
    return isEn
      ? 'Voice recording is not supported on this device.'
      : 'এই ডিভাইসে ভয়েস রেকর্ডিং সাপোর্ট করে না।';
  }
  return isEn
    ? 'Could not start voice recording. Please try again.'
    : 'ভয়েস রেকর্ডিং শুরু করা যায়নি। আবার চেষ্টা করো।';
}

async function buildUploadAuthHeaders(lang: 'bn' | 'en'): Promise<Record<string, string>> {
  let token = '';
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    token = session?.access_token || '';
  } catch {
    // Guest fallback when no session is available
  }

  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    'x-guest-id': getOrCreateGuestId(),
    'x-app-lang': lang,
  };
}

export function useGloryVoice(options: UseGloryVoiceOptions): UseGloryVoiceReturn {
  const lang: 'bn' | 'en' = options.lang === 'en' ? 'en' : 'bn';
  const [voiceState, setVoiceState] = useState<GloryVoiceState>('idle');
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [lastTiming, setLastTiming] = useState<GloryVoiceTiming | null>(null);

  const isSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  const voiceStateRef = useRef<GloryVoiceState>('idle');
  const langRef = useRef<'bn' | 'en'>(lang);
  const onTranscriptRef = useRef(options.onTranscript);
  const onErrorRef = useRef(options.onError);

  const sessionIdRef = useRef(0);
  const mountedRef = useRef(true);
  const isStoppingRef = useRef(false);
  const discardRef = useRef(false);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const ownsAudioCtxRef = useRef<boolean>(false);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const getSharedAudioContextRef = useRef(options.getSharedAudioContext);

  useEffect(() => {
    getSharedAudioContextRef.current = options.getSharedAudioContext;
  }, [options.getSharedAudioContext]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeTypeRef = useRef<string>('');
  const startedAtRef = useRef<number>(0);

  const stopFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const elapsedIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const maxDurationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const uploadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const failedAudioRef = useRef<PendingAudioUpload | null>(null);
  const cachedHeadersRef = useRef<{
    sessionId: number;
    promise: Promise<Record<string, string>>;
    value: Record<string, string> | null;
  } | null>(null);
  const cancelRef = useRef<() => void>(() => {});
  const stopRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    onTranscriptRef.current = options.onTranscript;
  }, [options.onTranscript]);

  useEffect(() => {
    onErrorRef.current = options.onError;
  }, [options.onError]);

  const setSafeState = useCallback((next: GloryVoiceState) => {
    voiceStateRef.current = next;
    if (mountedRef.current) {
      setVoiceState(next);
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (stopFallbackTimerRef.current) {
      clearTimeout(stopFallbackTimerRef.current);
      stopFallbackTimerRef.current = null;
    }
    if (elapsedIntervalRef.current) {
      clearInterval(elapsedIntervalRef.current);
      elapsedIntervalRef.current = null;
    }
    if (maxDurationTimerRef.current) {
      clearTimeout(maxDurationTimerRef.current);
      maxDurationTimerRef.current = null;
    }
  }, []);

  const releaseMicrophone = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore disconnect error
      }
      sourceNodeRef.current = null;
    }

    if (analyserRef.current) {
      try {
        analyserRef.current.disconnect();
      } catch {
        // Ignore disconnect error
      }
      analyserRef.current = null;
    }
    if (mountedRef.current) {
      setAnalyser(null);
    }

    if (streamRef.current) {
      try {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
      } catch {
        // Ignore track stop errors
      }
      streamRef.current = null;
    }

    if (audioCtxRef.current) {
      const ctx = audioCtxRef.current;
      const shouldClose = ownsAudioCtxRef.current;
      audioCtxRef.current = null;
      ownsAudioCtxRef.current = false;
      if (shouldClose) {
        try {
          if (ctx.state !== 'closed') {
            void ctx.close().catch(() => {});
          }
        } catch {
          // Ignore close errors
        }
      }
    }
  }, []);

  const abortUpload = useCallback(() => {
    if (uploadTimeoutRef.current) {
      clearTimeout(uploadTimeoutRef.current);
      uploadTimeoutRef.current = null;
    }
    if (uploadAbortRef.current) {
      try {
        uploadAbortRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      uploadAbortRef.current = null;
    }
  }, []);

  const reportError = useCallback(
    (message: string, allowRetry: boolean) => {
      if (!mountedRef.current) return;
      setError(message);
      setCanRetry(allowRetry);
      setSafeState('error');
      onErrorRef.current?.(message);
    },
    [setSafeState]
  );

  const uploadAudio = useCallback(
    async (
      pending: PendingAudioUpload,
      activeSessionId: number,
      timingMarks?: VoiceTimingMarks,
      prefetchedSessionId?: number
    ) => {
      const isEn = langRef.current === 'en';

      if (pending.blob.size > MAX_CLIENT_AUDIO_BYTES) {
        failedAudioRef.current = null;
        cachedHeadersRef.current = null;
        reportError(
          isEn
            ? 'Recording is too long (over 4 MB). Please speak a shorter message.'
            : 'রেকর্ডিংটি অনেক বড় হয়ে গেছে (৪ MB-এর বেশি)। একটু ছোট করে বলো।',
          false
        );
        return;
      }

      abortUpload();
      const abortController = new AbortController();
      uploadAbortRef.current = abortController;
      failedAudioRef.current = pending;

      const uploadTimeoutMs = computeClientUploadTimeoutMs(pending.durationSec);
      const timeoutSec = Math.round(uploadTimeoutMs / 1000);
      let timedOut = false;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        abortController.abort();
      }, uploadTimeoutMs);
      uploadTimeoutRef.current = timeoutId;

      if (mountedRef.current) {
        setError(null);
        setCanRetry(false);
      }
      setSafeState('transcribing');

      try {
        const prefetched =
          prefetchedSessionId !== undefined &&
          cachedHeadersRef.current &&
          cachedHeadersRef.current.sessionId === prefetchedSessionId
            ? cachedHeadersRef.current
            : null;
        cachedHeadersRef.current = null;

        let headers: Record<string, string>;
        if (prefetched && prefetched.value) {
          headers = prefetched.value;
        } else if (prefetched) {
          headers = await prefetched.promise;
        } else {
          headers = await buildUploadAuthHeaders(langRef.current);
        }

        if (sessionIdRef.current !== activeSessionId || !mountedRef.current) {
          return;
        }

        const formData = new FormData();
        formData.append('file', pending.blob, pending.fileName);
        if (Number.isFinite(pending.durationSec) && pending.durationSec > 0) {
          formData.append('durationSec', String(Math.round(pending.durationSec * 100) / 100));
        }

        const tUploadStart = nowMs();
        const res = await fetch(resolveApiUrl('/api/glory/transcribe'), {
          method: 'POST',
          headers,
          body: formData,
          signal: abortController.signal,
        });

        if (sessionIdRef.current !== activeSessionId || !mountedRef.current) {
          return;
        }

        let payload: GloryTranscribeResponse | null = null;
        try {
          payload = (await res.json()) as GloryTranscribeResponse;
        } catch {
          payload = null;
        }
        const tReplyDone = nowMs();

        if (uploadTimeoutRef.current === timeoutId) {
          clearTimeout(timeoutId);
          uploadTimeoutRef.current = null;
        }

        if (!res.ok) {
          console.warn('[gloryVoice] transcribe HTTP error', {
            status: res.status,
            bytes: pending.blob.size,
            mimeType: pending.mimeType,
            code: (payload as { code?: unknown } | null)?.code,
          });
          const message =
            (payload && typeof payload.error === 'string' && payload.error.trim()) ||
            (res.status === 429
              ? isEn
                ? 'Too many voice requests. Please wait a moment.'
                : 'খুব দ্রুত চেষ্টা করছো, একটু পরে আবার চেষ্টা করো।'
              : isEn
              ? 'Could not transcribe your voice. Tap retry.'
              : 'ভয়েস লেখায় রূপান্তর করা যায়নি। আবার চেষ্টা করো।');
          const retryable = res.status !== 400 && res.status !== 413 && res.status !== 415;
          if (!retryable) {
            failedAudioRef.current = null;
          }
          reportError(message, retryable);
          return;
        }

        const rawText = typeof payload?.text === 'string' ? payload.text : '';
        const normalizedText = rawText.normalize('NFC').trim();
        if (payload?.isSilence || !normalizedText) {
          failedAudioRef.current = pending;
          reportError(
            isEn
              ? 'Nothing was heard. Speak again or tap Retry.'
              : 'কিছু শোনা যায়নি। আবার বলো বা Retry চাপো।',
            true
          );
          return;
        }

        failedAudioRef.current = null;

        if (mountedRef.current) {
          setError(null);
          setCanRetry(false);
        }
        setSafeState('idle');

        const roundTripMs = Math.max(0, tReplyDone - tUploadStart);
        const headerModelMsRaw = res.headers.get('X-Glory-Model-Ms');
        const headerModelMs = headerModelMsRaw ? Number.parseFloat(headerModelMsRaw) : NaN;
        const payloadModelMs =
          typeof payload?.modelLatencyMs === 'number' && Number.isFinite(payload.modelLatencyMs)
            ? payload.modelLatencyMs
            : Number.isFinite(headerModelMs)
            ? headerModelMs
            : 0;
        const modelReplyMs = Math.max(0, Math.round(payloadModelMs));
        const uploadMs = Math.max(0, Math.round(roundTripMs - modelReplyMs));
        const stopToBlobMs = timingMarks
          ? Math.max(0, Math.round(timingMarks.tBlobReady - timingMarks.tStopPressed))
          : 0;
        const originTime = timingMarks ? timingMarks.tStopPressed : tUploadStart;
        const modelId =
          typeof payload?.modelId === 'string' && payload.modelId ? payload.modelId : undefined;

        onTranscriptRef.current(normalizedText, {
          detectedLanguage: payload?.detectedLanguage,
          fallbackUsed: payload?.fallbackUsed,
          isSilence: false,
          ...(modelId ? { modelId } : {}),
        });

        // Strictly metadata-only timing log: NEVER transcript text, audio bytes, or keys.
        const recordShownTiming = () => {
          if (sessionIdRef.current !== activeSessionId || !mountedRef.current) {
            return;
          }
          const tTextShown = nowMs();
          const timing: GloryVoiceTiming = {
            stopToBlobMs,
            uploadMs,
            modelReplyMs,
            replyToShownMs: Math.max(0, Math.round(tTextShown - tReplyDone)),
            totalMs: Math.max(0, Math.round(tTextShown - originTime)),
            audioBytes: pending.blob.size,
            mimeType: pending.mimeType,
            durationSec: Math.round(pending.durationSec * 100) / 100,
            ...(modelId ? { modelId } : {}),
          };
          console.info('[gloryVoiceTiming]', JSON.stringify(timing));
          setLastTiming(timing);
        };

        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(recordShownTiming);
        } else {
          recordShownTiming();
        }
      } catch (err) {
        if (sessionIdRef.current !== activeSessionId || !mountedRef.current) {
          return;
        }
        if (timedOut) {
          failedAudioRef.current = pending;
          reportError(
            isEn
              ? `Voice typing timed out (${timeoutSec}s). Tap Retry.`
              : `${toBanglaDigits(timeoutSec)} সেকেন্ডেও উত্তর আসেনি। Retry চাপো।`,
            true
          );
          return;
        }
        if (abortController.signal.aborted) {
          return;
        }
        console.warn('[gloryVoice] upload failed', {
          errName: err instanceof Error ? err.name : 'UnknownError',
          timedOut,
          bytes: pending.blob.size,
          mimeType: pending.mimeType,
        });
        const isOffline =
          typeof navigator !== 'undefined' && navigator.onLine === false;
        const message = isOffline
          ? isEn
            ? 'No internet connection. Tap retry when back online.'
            : 'ইন্টারনেট সংযোগ নেই। সংযোগ এলে আবার চেষ্টা করো।'
          : err instanceof Error && err.name === 'AbortError'
          ? isEn
            ? `Voice typing timed out (${timeoutSec}s). Tap Retry.`
            : `${toBanglaDigits(timeoutSec)} সেকেন্ডেও উত্তর আসেনি। Retry চাপো।`
          : isEn
          ? 'Could not reach the voice service. Tap retry.'
          : 'ভয়েস সার্ভারে সংযোগ করা যায়নি। আবার চেষ্টা করো।';
        reportError(message, true);
      } finally {
        if (uploadTimeoutRef.current === timeoutId) {
          clearTimeout(timeoutId);
          uploadTimeoutRef.current = null;
        }
        if (uploadAbortRef.current === abortController) {
          uploadAbortRef.current = null;
        }
      }
    },
    [abortUpload, reportError, setSafeState]
  );

  const cancel = useCallback(() => {
    sessionIdRef.current += 1;
    discardRef.current = true;
    isStoppingRef.current = false;
    clearTimers();
    abortUpload();

    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        recorder.stop();
      } catch {
        // Ignore stop errors during cancel
      }
    }

    chunksRef.current = [];
    failedAudioRef.current = null;
    cachedHeadersRef.current = null;
    releaseMicrophone();

    if (mountedRef.current) {
      setElapsedSec(0);
      setError(null);
      setCanRetry(false);
      setLastTiming(null);
    }
    setSafeState('idle');
  }, [abortUpload, clearTimers, releaseMicrophone, setSafeState]);

  useEffect(() => {
    cancelRef.current = cancel;
  }, [cancel]);

  const dismissError = useCallback(() => {
    if (mountedRef.current) {
      setElapsedSec(0);
      setError(null);
      setCanRetry(false);
    }
    if (voiceStateRef.current === 'error') {
      setSafeState('idle');
    }
  }, [setSafeState]);

  const start = useCallback(async () => {
    const isEn = langRef.current === 'en';
    if (!isSupported) {
      reportError(
        isEn
          ? 'Voice recording is not supported on this browser.'
          : 'এই ব্রাউজারে ভয়েস রেকর্ডিং সাপোর্ট করে না।',
        false
      );
      return;
    }

    if (
      voiceStateRef.current === 'starting' ||
      voiceStateRef.current === 'listening' ||
      voiceStateRef.current === 'transcribing'
    ) {
      return;
    }

    // Clear any prior session / failed audio cleanly before a new recording
    sessionIdRef.current += 1;
    const activeSessionId = sessionIdRef.current;
    discardRef.current = false;
    isStoppingRef.current = false;
    clearTimers();
    abortUpload();
    releaseMicrophone();
    chunksRef.current = [];
    failedAudioRef.current = null;
    cachedHeadersRef.current = null;

    if (mountedRef.current) {
      setElapsedSec(0);
      setError(null);
      setCanRetry(false);
    }
    setSafeState('starting');

    // Synchronously acquire/unlock AudioContext during user tap before awaiting getUserMedia
    const sharedCtx = getSharedAudioContextRef.current?.() ?? null;
    if (sharedCtx && sharedCtx.state !== 'closed') {
      audioCtxRef.current = sharedCtx;
      ownsAudioCtxRef.current = false;
      void tryResumeAudioContext(sharedCtx);
    } else {
      const localCtx = getOrCreateUnlockedAudioContext(null);
      if (localCtx) {
        audioCtxRef.current = localCtx;
        ownsAudioCtxRef.current = true;
      }
    }

    // Warm TCP/TLS connection and pre-resolve auth headers while the user speaks
    // so stop() spends 0ms waiting on supabase.auth.getSession().
    void fetch(resolveApiUrl('/api/glory/transcribe'), { method: 'OPTIONS' }).catch(() => {});
    const headerPromise = buildUploadAuthHeaders(langRef.current).then((resolved) => {
      if (cachedHeadersRef.current && cachedHeadersRef.current.sessionId === activeSessionId) {
        cachedHeadersRef.current.value = resolved;
      }
      return resolved;
    });
    cachedHeadersRef.current = {
      sessionId: activeSessionId,
      promise: headerPromise,
      value: null,
    };

    let stream: MediaStream | null = null;
    try {
      stream = await getAudioStreamWithFallback();
    } catch (err) {
      if (sessionIdRef.current !== activeSessionId || !mountedRef.current) {
        return;
      }
      console.warn('[gloryVoice] getAudioStreamWithFallback failed', {
        errName: err instanceof Error ? err.name : 'UnknownError',
        kind: classifyVoiceError(err),
      });
      releaseMicrophone();
      reportError(getMicPermissionError(err, isEn), false);
      return;
    }

    // Guard against cancel/unmount while awaiting permission dialog
    if (sessionIdRef.current !== activeSessionId || !mountedRef.current || discardRef.current) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      releaseMicrophone();
      return;
    }

    streamRef.current = stream;

    try {
      const ctx = audioCtxRef.current && audioCtxRef.current.state !== 'closed'
        ? audioCtxRef.current
        : getOrCreateUnlockedAudioContext(null);
      if (ctx) {
        if (!audioCtxRef.current || audioCtxRef.current !== ctx) {
          audioCtxRef.current = ctx;
          ownsAudioCtxRef.current = sharedCtx !== ctx;
        }
        if (ctx.state === 'suspended') {
          void tryResumeAudioContext(ctx);
        }
        const source = ctx.createMediaStreamSource(stream);
        const node = ctx.createAnalyser();
        node.fftSize = 512;
        node.smoothingTimeConstant = 0.72;
        node.minDecibels = -85;
        node.maxDecibels = -18;
        source.connect(node);
        // Intentionally NOT connected to ctx.destination to avoid feedback.
        sourceNodeRef.current = source;
        analyserRef.current = node;
        if (mountedRef.current) {
          setAnalyser(node);
        }
      }
    } catch (ctxErr) {
      // Analyser is purely visual; continue recording even if AudioContext is suspended or fails.
      console.warn('[gloryVoice] Analyser setup skipped', {
        errName: ctxErr instanceof Error ? ctxErr.name : 'UnknownError',
        ctxState: audioCtxRef.current?.state ?? 'none',
      });
    }

    if (sessionIdRef.current !== activeSessionId || !mountedRef.current || discardRef.current) {
      releaseMicrophone();
      return;
    }

    try {
      const { recorder, mimeType: effectiveMime } = createMediaRecorderWithFallback(
        stream,
        undefined,
        AUDIO_BITRATE_BPS
      );
      mimeTypeRef.current = effectiveMime;
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (!discardRef.current && ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        if (sessionIdRef.current !== activeSessionId || discardRef.current) return;
        clearTimers();
        releaseMicrophone();
        mediaRecorderRef.current = null;
        chunksRef.current = [];
        isStoppingRef.current = false;
        if (mountedRef.current) {
          setElapsedSec(0);
        }
        reportError(
          langRef.current === 'en'
            ? 'Recording interrupted. Please try again.'
            : 'রেকর্ডিংয়ে সমস্যা হয়েছে। আবার চেষ্টা করো।',
          false
        );
      };

      // Record the WHOLE utterance continuously with NO pause-splitting and NO live transcription.
      // Auto-stop at 3:00 (180s) and transcribe everything recorded so far without discarding audio.
      recorder.start(250);
      startedAtRef.current = Date.now();
      if (mountedRef.current) {
        setElapsedSec(0);
      }
      elapsedIntervalRef.current = setInterval(() => {
        if (
          sessionIdRef.current !== activeSessionId ||
          voiceStateRef.current !== 'listening' ||
          isStoppingRef.current
        ) {
          return;
        }
        const elapsedMs = Math.max(0, Date.now() - startedAtRef.current);
        const nextSec = Math.min(MAX_RECORDING_SECONDS, Math.floor(elapsedMs / 1000));
        if (mountedRef.current) {
          setElapsedSec((prev) => (prev === nextSec ? prev : nextSec));
        }
        if (elapsedMs >= MAX_RECORDING_SECONDS * 1000) {
          void stopRef.current();
        }
      }, 250);
      maxDurationTimerRef.current = setTimeout(() => {
        if (
          sessionIdRef.current === activeSessionId &&
          voiceStateRef.current === 'listening' &&
          !isStoppingRef.current
        ) {
          if (mountedRef.current) {
            setElapsedSec(MAX_RECORDING_SECONDS);
          }
          void stopRef.current();
        }
      }, MAX_RECORDING_SECONDS * 1000);
      setSafeState('listening');
    } catch (recErr) {
      console.warn('[gloryVoice] MediaRecorder start error', {
        errName: recErr instanceof Error ? recErr.name : 'UnknownError',
        errMsg: recErr instanceof Error ? recErr.message : String(recErr || ''),
      });
      releaseMicrophone();
      mediaRecorderRef.current = null;
      chunksRef.current = [];
      reportError(
        isEn
          ? 'Could not start audio recorder on this device.'
          : 'এই ডিভাইসে অডিও রেকর্ডার চালু করা যায়নি।',
        false
      );
    }
  }, [abortUpload, clearTimers, isSupported, releaseMicrophone, reportError, setSafeState]);

  const stop = useCallback(async () => {
    if (isStoppingRef.current) return;
    const currentState = voiceStateRef.current;

    if (currentState === 'starting') {
      cancel();
      return;
    }
    if (currentState !== 'listening') {
      return;
    }

    isStoppingRef.current = true;
    clearTimers();
    if (mountedRef.current) {
      setElapsedSec(0);
    }
    const tStopPressed = nowMs();
    const activeSessionId = sessionIdRef.current;
    const durationSec =
      startedAtRef.current > 0 ? Math.max(0.1, (Date.now() - startedAtRef.current) / 1000) : 0;

    const recorder = mediaRecorderRef.current;
    const effectiveMime = mimeTypeRef.current || recorder?.mimeType || 'audio/webm';

    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        let settled = false;
        let postStopFlushTimer: ReturnType<typeof setTimeout> | null = null;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (postStopFlushTimer) {
            clearTimeout(postStopFlushTimer);
            postStopFlushTimer = null;
          }
          if (stopFallbackTimerRef.current) {
            clearTimeout(stopFallbackTimerRef.current);
            stopFallbackTimerRef.current = null;
          }
          resolve();
        };

        const prevOnStop = recorder.onstop;
        recorder.onstop = (ev: Event) => {
          try {
            prevOnStop?.call(recorder, ev);
          } catch {
            // Ignore prior onstop errors
          }
          // Allow any trailing queued ondataavailable chunk to flush on slower Android WebViews/Safari
          postStopFlushTimer = setTimeout(finish, 100);
        };
        stopFallbackTimerRef.current = setTimeout(finish, RECORDER_STOP_FALLBACK_MS);

        // Capture a short 250ms tail before stopping so final words/syllables are never clipped
        setTimeout(() => {
          try {
            if (typeof recorder.requestData === 'function') {
              try {
                recorder.requestData();
              } catch {
                // Ignore requestData errors if unsupported
              }
            }
            if (recorder.state !== 'inactive') {
              recorder.stop();
            } else {
              finish();
            }
          } catch {
            finish();
          }
        }, 250);
      });
    }

    mediaRecorderRef.current = null;
    // IMMEDIATELY release microphone tracks & AudioContext before starting upload.
    releaseMicrophone();
    isStoppingRef.current = false;

    if (sessionIdRef.current !== activeSessionId || discardRef.current || !mountedRef.current) {
      chunksRef.current = [];
      cachedHeadersRef.current = null;
      return;
    }

    const recordedChunks = chunksRef.current;
    chunksRef.current = [];

    const blob = new Blob(recordedChunks, { type: effectiveMime });
    const tBlobReady = nowMs();
    const uploadMeta = buildAudioUploadMeta(blob, effectiveMime, 'glory-voice');
    if (!uploadMeta.valid) {
      console.warn('[gloryVoice] empty audio blob on stop', {
        chunks: recordedChunks.length,
        mimeType: uploadMeta.mimeType,
        ctxState: audioCtxRef.current?.state ?? 'none',
      });
      cachedHeadersRef.current = null;
      const isEn = langRef.current === 'en';
      reportError(
        isEn
          ? 'Nothing was heard. Please try again.'
          : 'কিছু শোনা যায়নি। আবার চেষ্টা করো।',
        false
      );
      return;
    }

    await uploadAudio(
      {
        blob,
        mimeType: uploadMeta.mimeType,
        fileName: uploadMeta.fileName,
        durationSec,
      },
      activeSessionId,
      { tStopPressed, tBlobReady },
      activeSessionId
    );
  }, [cancel, clearTimers, releaseMicrophone, reportError, uploadAudio]);

  useEffect(() => {
    stopRef.current = stop;
  }, [stop]);

  const retry = useCallback(async () => {
    const pending = failedAudioRef.current;
    if (!pending || voiceStateRef.current === 'transcribing') {
      return;
    }
    sessionIdRef.current += 1;
    const activeSessionId = sessionIdRef.current;
    discardRef.current = false;
    await uploadAudio(pending, activeSessionId);
  }, [uploadAudio]);

  // Escape key & Android Back cancel cleanly while listening (discards audio).
  const isListeningActive = voiceState === 'starting' || voiceState === 'listening';
  useEffect(() => {
    if (!isListeningActive || typeof window === 'undefined') {
      return;
    }

    let closedByBack = false;
    const backToken = backNavigationStack.push({
      subViewName: 'glory_voice_listening',
      onBack: () => {
        closedByBack = true;
        cancelRef.current();
      },
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (!closedByBack) {
        backNavigationStack.remove(backToken);
      }
    };
  }, [isListeningActive]);

  // Guaranteed mic release on unmount, pagehide, and visibilitychange.
  useEffect(() => {
    mountedRef.current = true;

    const handlePageHide = () => {
      cancel();
    };

    const handleVisibilityChange = () => {
      if (
        document.hidden &&
        (voiceStateRef.current === 'starting' || voiceStateRef.current === 'listening')
      ) {
        cancel();
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      mountedRef.current = false;
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      sessionIdRef.current += 1;
      discardRef.current = true;
      clearTimers();
      abortUpload();

      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.ondataavailable = null;
          recorder.onstop = null;
          recorder.onerror = null;
          recorder.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
      chunksRef.current = [];
      failedAudioRef.current = null;
      cachedHeadersRef.current = null;
      releaseMicrophone();
    };
  }, [abortUpload, cancel, clearTimers, releaseMicrophone]);

  return {
    voiceState,
    analyser,
    elapsedSec,
    error,
    canRetry,
    isSupported,
    lastTiming,
    start,
    stop,
    cancel,
    retry,
    dismissError,
  };
}
