'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Mic, MicOff, X, AlertCircle } from 'lucide-react';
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
import { backNavigationStack } from '@/lib/backNavigationStack';
import { GloryMenuButton } from './GloryMenuPanel';
import { GloryVoiceWaveCanvas, type GloryVoiceWaveMode } from './GloryVoiceWaveCanvas';
import type { FigiClipId } from './figiConfig';
import type { OrbMood } from './useOrbMood';
import type { AIAgentLanguage, OrbState } from '@/types/aiAgent';

const SILENCE_AUTO_SEND_MS = 1400;
const BASE_SPEECH_RMS_THRESHOLD = 0.004;
const MIN_SPEECH_FRAMES = 2; // ~100ms of speech before arming silence auto-send
const STOP_TAIL_MS = 250; // Keep trailing syllables from being clipped
const AUDIO_BITRATE_BPS = 28_000;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

async function buildAuthHeaders(lang: 'bn' | 'en'): Promise<Record<string, string>> {
  let token = '';
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    token = session?.access_token || '';
  } catch {}
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    'x-guest-id': getOrCreateGuestId(),
    'x-app-lang': lang,
  };
}

export interface GloryVoiceChatScreenProps {
  isOpen: boolean;
  getSharedAudioContext?: () => AudioContext | null;
  onClose: (summary: { durationSec: number }) => void;
  onOpenMenu: () => void;
  assistantEnabled?: boolean;
  assistantCharacter: 'glory' | 'figi';
  figiController: {
    clipId: FigiClipId;
    nextClipId: FigiClipId | null;
    transitionNonce: number;
    urgent: boolean;
    ignoreCursor?: boolean;
    onClipNearEnd: () => void;
    onClipError: (brokenId: FigiClipId) => void;
    onCursorActiveChange?: (active: boolean) => void;
    onCursorPreempted?: () => void;
  };
  gloryOrbProps: {
    mood: OrbMood;
    orbState: OrbState;
    thoughtText: string | null;
    isThinking: boolean;
    isGiggling: boolean;
    isEnjoying: boolean;
    isLight: boolean;
    language: AIAgentLanguage;
    onTap: (source?: 'touch' | 'mouse') => void;
  };
  isThinking: boolean;
  isTyping: boolean;
  isOnline: boolean;
  isLimitExhausted: boolean;
  onSendTranscript: (text: string) => Promise<void>;
  onMicActivityChange?: (active: boolean) => void;
  onAnalyserChange?: (analyser: AnalyserNode | null) => void;
  onOpenPlus?: () => void;
  renderedConversation: React.ReactNode;
  thinkingIndicator?: React.ReactNode;
  streamingIndicator?: React.ReactNode;
  isLight: boolean;
  isBn: boolean;
}

export function GloryVoiceChatScreen({
  isOpen,
  getSharedAudioContext,
  onClose,
  onOpenMenu,
  assistantEnabled = true,
  assistantCharacter,
  figiController,
  gloryOrbProps,
  isThinking,
  isTyping,
  isOnline,
  isLimitExhausted,
  onSendTranscript,
  onMicActivityChange,
  onAnalyserChange,
  renderedConversation,
  thinkingIndicator,
  streamingIndicator,
  isLight,
  isBn,
}: GloryVoiceChatScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [isMuted, setIsMuted] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [friendlyError, setFriendlyError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);

  const startedAtRef = useRef<number>(Date.now());
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const ownsAudioCtxRef = useRef<boolean>(false);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const lastCtxResumeAttemptRef = useRef<number>(0);
  const getSharedAudioContextRef = useRef(getSharedAudioContext);
  getSharedAudioContextRef.current = getSharedAudioContext;
  const recorderRef = useRef<MediaRecorder | null>(null);
  const manualFlushRecorderRef = useRef<MediaRecorder | null>(null);
  const mimeTypeRef = useRef<string>('audio/webm');
  const hasSpokenRef = useRef(false);
  const speechFramesRef = useRef(0);
  const lastSpeechAtRef = useRef<number>(0);
  const vadIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const smoothedLevelRef = useRef(0);
  const unmountedRef = useRef(false);
  const isBusyRef = useRef(false);
  const isMutedRef = useRef(false);
  const isTranscribingRef = useRef(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const cachedHeadersRef = useRef<Record<string, string> | null>(null);
  const stopPressedAtRef = useRef<number>(0);
  const onSendTranscriptRef = useRef(onSendTranscript);
  const onMicActivityChangeRef = useRef(onMicActivityChange);

  isBusyRef.current = isThinking || isTyping;
  isMutedRef.current = isMuted;
  isTranscribingRef.current = isTranscribing;
  onSendTranscriptRef.current = onSendTranscript;
  onMicActivityChangeRef.current = onMicActivityChange;

  useEffect(() => {
    onAnalyserChange?.(analyserNode);
  }, [analyserNode, onAnalyserChange]);

  // Pre-warm transcription endpoint & auth headers while voice screen is open
  useEffect(() => {
    if (!isOpen) {
      cachedHeadersRef.current = null;
      return;
    }
    let active = true;
    void fetch(resolveApiUrl('/api/glory/transcribe'), { method: 'OPTIONS' }).catch(() => {});
    void buildAuthHeaders(isBn ? 'bn' : 'en').then((hdrs) => {
      if (active) cachedHeadersRef.current = hdrs;
    });
    return () => {
      active = false;
    };
  }, [isOpen, isBn]);

  // Scroll conversation into view as messages arrive
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [renderedConversation, isThinking, isTyping]);

  const stopRecordingSegment = useCallback((discard: boolean, allowMutedFlush = false) => {
    if (!discard) {
      stopPressedAtRef.current = performance.now();
    }
    if (vadIntervalRef.current) {
      clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
    }
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      try {
        if (discard) {
          if (manualFlushRecorderRef.current === rec) {
            manualFlushRecorderRef.current = null;
          }
          rec.ondataavailable = null;
          rec.onstop = null;
          rec.onerror = null;
          rec.stop();
        } else {
          if (allowMutedFlush) {
            manualFlushRecorderRef.current = rec;
          }
          // Capture a short 250ms tail so the final word is never clipped
          window.setTimeout(() => {
            try {
              if (rec.state !== 'inactive') {
                if (typeof rec.requestData === 'function') {
                  try { rec.requestData(); } catch {}
                }
                rec.stop();
              }
            } catch {}
          }, STOP_TAIL_MS);
        }
      } catch {}
    }
    hasSpokenRef.current = false;
    speechFramesRef.current = 0;
  }, []);

  const releaseAllMic = useCallback(() => {
    stopRecordingSegment(true);
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {}
      sourceNodeRef.current = null;
    }
    if (analyserRef.current) {
      try {
        analyserRef.current.disconnect();
      } catch {}
      analyserRef.current = null;
    }
    if (!unmountedRef.current) {
      setAnalyserNode(null);
    }
    if (streamRef.current) {
      try {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
      } catch {}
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
        } catch {}
      }
    }
    smoothedLevelRef.current = 0;
    if (!unmountedRef.current) {
      setMicLevel(0);
    }
    onMicActivityChangeRef.current?.(false);
  }, [stopRecordingSegment]);

  const transcribeAndSend = useCallback(
    async (blob: Blob, mimeType: string, durationSec: number, allowWhenMuted = false) => {
      if (unmountedRef.current || !isOpen || (isMutedRef.current && !allowWhenMuted)) return;
      const uploadMeta = buildAudioUploadMeta(blob, mimeType, 'voice_chat');
      if (!uploadMeta.valid || uploadMeta.size > MAX_AUDIO_BYTES) return;
      if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        setFriendlyError(
          isBn
            ? 'ইন্টারনেট সংযোগ নেই। সংযোগ এলে আবার বলো।'
            : 'No internet connection. Please check your network.'
        );
        return;
      }
      if (isLimitExhausted) {
        setFriendlyError(
          isBn
            ? 'আজকের ব্যবহারের সীমা শেষ হয়েছে।'
            : "Today's usage limit has been reached."
        );
        setIsMuted(true);
        return;
      }

      setIsTranscribing(true);
      isTranscribingRef.current = true;
      onMicActivityChangeRef.current?.(false);

      const tStopRef = stopPressedAtRef.current || performance.now();
      const tBlobReady = performance.now();

      try {
        const headers = cachedHeadersRef.current || (await buildAuthHeaders(isBn ? 'bn' : 'en'));
        cachedHeadersRef.current = headers;
        const formData = new FormData();
        formData.append('file', blob, uploadMeta.fileName);
        if (durationSec > 0) {
          formData.append('durationSec', String(Math.round(durationSec * 100) / 100));
        }

        const tUploadStart = performance.now();
        const res = await fetch(resolveApiUrl('/api/glory/transcribe'), {
          method: 'POST',
          headers,
          body: formData,
        });

        const payload = await res.json().catch(() => null);
        const tUploadEnd = performance.now();
        if (!res.ok) {
          console.warn('[gloryVoiceChat] transcribe HTTP error', {
            status: res.status,
            bytes: uploadMeta.size,
            mimeType: uploadMeta.mimeType,
          });
          if (res.status === 429) {
            setFriendlyError(
              isBn
                ? 'খুব দ্রুত চেষ্টা করছো, একটু পরে আবার বলো।'
                : 'Too many requests. Please wait a moment.'
            );
          } else {
            const serverMsg = typeof payload?.error === 'string' ? payload.error.trim() : '';
            setFriendlyError(
              serverMsg ||
                (isBn
                  ? `কথা প্রসেস করা যায়নি (${res.status})। আবার বলো।`
                  : `Could not transcribe (${res.status}). Please try again.`)
            );
          }
          return;
        }

        const rawText = typeof payload?.text === 'string' ? payload.text : '';
        const cleanText = rawText.normalize('NFC').trim();
        // Never send empty or noise-only text
        if (payload?.isSilence || !cleanText || !/[\p{L}\p{N}]/u.test(cleanText)) {
          setFriendlyError(
            isBn
              ? 'স্পষ্ট কথা শোনা যায়নি, একটু কাছ থেকে আবার বলো।'
              : "Didn't catch clear speech. Please speak again."
          );
          return;
        }

        setFriendlyError(null);
        const tAiSent = performance.now();
        await onSendTranscriptRef.current(cleanText);
        const tAiDone = performance.now();

        console.info(
          '[gloryVoicePipeline]',
          JSON.stringify({
            stopToBlobMs: Math.round(Math.max(0, tBlobReady - tStopRef)),
            uploadAndSttMs: Math.round(tUploadEnd - tUploadStart),
            modelLatencyMs:
              typeof payload?.modelLatencyMs === 'number' ? payload.modelLatencyMs : null,
            transcriptToAiSentMs: Math.round(tAiSent - tUploadEnd),
            aiRoundTripMs: Math.round(tAiDone - tAiSent),
            totalAfterSpeechMs: Math.round(tAiDone - tStopRef),
            audioBytes: blob.size,
            modelId: payload?.modelId || null,
          })
        );
      } catch (err) {
        console.warn('[gloryVoiceChat] upload/transcribe failed', {
          errName: err instanceof Error ? err.name : 'UnknownError',
          bytes: uploadMeta.size,
          mimeType: uploadMeta.mimeType,
        });
        setFriendlyError(
          isBn
            ? 'কথা বুঝতে সমস্যা হয়েছে, আবার বলো।'
            : 'Could not transcribe that. Please speak again.'
        );
      } finally {
        if (!unmountedRef.current) {
          setIsTranscribing(false);
          isTranscribingRef.current = false;
        }
      }
    },
    [isOpen, isOnline, isBn, isLimitExhausted]
  );

  const startListeningSegment = useCallback(async () => {
    if (
      unmountedRef.current ||
      !isOpen ||
      isMutedRef.current ||
      isBusyRef.current ||
      isTranscribingRef.current
    ) {
      return;
    }

    if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      setFriendlyError(
        isBn
          ? 'ইন্টারনেট সংযোগ নেই। সংযোগ এলে আবার চেষ্টা করো।'
          : 'No internet connection. Please connect and try again.'
      );
      onMicActivityChangeRef.current?.(false);
      return;
    }

    if (isLimitExhausted) {
      setFriendlyError(
        isBn ? 'আজকের ব্যবহারের সীমা শেষ হয়েছে।' : "Today's usage limit has been reached."
      );
      setIsMuted(true);
      onMicActivityChangeRef.current?.(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setFriendlyError(
        isBn
          ? 'এই ডিভাইসে মাইক্রোফোন সাপোর্ট করে না।'
          : 'Microphone is not supported on this browser.'
      );
      setIsMuted(true);
      return;
    }

    try {
      if (!streamRef.current) {
        const stream = await getAudioStreamWithFallback();
        if (unmountedRef.current || !isOpen || isMutedRef.current) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;

        try {
          const sharedCtx = getSharedAudioContextRef.current?.() ?? null;
          let ctx = audioCtxRef.current;
          if (sharedCtx && sharedCtx.state !== 'closed') {
            ctx = sharedCtx;
            ownsAudioCtxRef.current = false;
          } else if (!ctx || ctx.state === 'closed') {
            ctx = getOrCreateUnlockedAudioContext(null);
            ownsAudioCtxRef.current = Boolean(ctx);
          }
          if (ctx) {
            audioCtxRef.current = ctx;
            if (ctx.state === 'suspended') {
              void tryResumeAudioContext(ctx);
            }
            const src = ctx.createMediaStreamSource(stream);
            const node = ctx.createAnalyser();
            node.fftSize = 512;
            node.smoothingTimeConstant = 0.72;
            src.connect(node);
            sourceNodeRef.current = src;
            analyserRef.current = node;
            setAnalyserNode(node);
          }
        } catch (ctxErr) {
          console.warn('[gloryVoiceChat] Analyser setup skipped; recording continues', {
            errName: ctxErr instanceof Error ? ctxErr.name : 'UnknownError',
            ctxState: audioCtxRef.current?.state ?? 'none',
          });
        }
      } else if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        void tryResumeAudioContext(audioCtxRef.current);
      }

      if (recorderRef.current && recorderRef.current.state === 'recording') {
        return;
      }

      const { recorder: rec, mimeType: effectiveMime } = createMediaRecorderWithFallback(
        streamRef.current,
        undefined,
        AUDIO_BITRATE_BPS
      );
      const localChunks: Blob[] = [];
      const segmentStartedAt = Date.now();
      mimeTypeRef.current = effectiveMime;
      recorderRef.current = rec;
      hasSpokenRef.current = false;
      speechFramesRef.current = 0;
      lastSpeechAtRef.current = Date.now();

      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          localChunks.push(ev.data);
        }
      };

      rec.onstop = () => {
        const isManualFlush = manualFlushRecorderRef.current === rec;
        if (manualFlushRecorderRef.current === rec) {
          manualFlushRecorderRef.current = null;
        }
        const durationSec = Math.max(0, (Date.now() - segmentStartedAt) / 1000);
        if (localChunks.length > 0 && (!isMutedRef.current || isManualFlush) && !isBusyRef.current) {
          const blob = new Blob(localChunks, { type: effectiveMime });
          void transcribeAndSend(blob, effectiveMime, durationSec, isManualFlush);
        }
      };

      rec.start(100);
      onMicActivityChangeRef.current?.(true);

      // 50ms VAD + smoothed level loop (non-blocking if AudioContext is suspended)
      const analyser = analyserRef.current;
      const dataBuf = analyser ? new Float32Array(analyser.fftSize) : null;
      let noiseFloorRms = 0.002;
      if (vadIntervalRef.current) clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = setInterval(() => {
        if (
          unmountedRef.current ||
          !isOpen ||
          isMutedRef.current ||
          isBusyRef.current ||
          isTranscribingRef.current
        ) {
          return;
        }
        const ctxState = audioCtxRef.current?.state;
        if (ctxState === 'suspended') {
          const nowMs = Date.now();
          if (nowMs - lastCtxResumeAttemptRef.current >= 500) {
            lastCtxResumeAttemptRef.current = nowMs;
            void tryResumeAudioContext(audioCtxRef.current);
          }
          // Do not freeze manual send/mute or recording while suspended; skip only RMS auto-send
          return;
        }
        if (analyser && dataBuf) {
          analyser.getFloatTimeDomainData(dataBuf);
          let sumSq = 0;
          for (let i = 0; i < dataBuf.length; i++) {
            sumSq += dataBuf[i] * dataBuf[i];
          }
          const rms = Math.sqrt(sumSq / dataBuf.length);
          // Smoothed mic level (adaptive so soft speech differs visibly from silence)
          const levelGate = Math.max(noiseFloorRms * 1.6, 0.003);
          const effectiveLevel = Math.max(0, rms - levelGate);
          const mappedLevel = effectiveLevel > 0 ? Math.min(1, Math.sqrt(effectiveLevel * 18)) : 0;
          smoothedLevelRef.current =
            mappedLevel > smoothedLevelRef.current
              ? smoothedLevelRef.current * 0.45 + mappedLevel * 0.55
              : smoothedLevelRef.current * 0.85 + mappedLevel * 0.15;
          setMicLevel(smoothedLevelRef.current);

          const adaptiveThreshold = Math.max(BASE_SPEECH_RMS_THRESHOLD, noiseFloorRms * 2.2);
          if (rms >= adaptiveThreshold) {
            speechFramesRef.current += 1;
            if (speechFramesRef.current >= MIN_SPEECH_FRAMES) {
              hasSpokenRef.current = true;
              lastSpeechAtRef.current = Date.now();
              setFriendlyError((prev) => (prev ? null : prev));
            }
          } else {
            speechFramesRef.current = Math.max(0, speechFramesRef.current - 1);
            if (!hasSpokenRef.current) {
              const alpha = rms < noiseFloorRms ? 0.15 : 0.03;
              noiseFloorRms = Math.min(0.015, Math.max(0.001, noiseFloorRms * (1 - alpha) + rms * alpha));
            }
          }

          if (
            hasSpokenRef.current &&
            Date.now() - lastSpeechAtRef.current >= SILENCE_AUTO_SEND_MS
          ) {
            stopRecordingSegment(false);
          }
        }
      }, 50);
    } catch (err: unknown) {
      const kind = classifyVoiceError(err);
      console.warn('[gloryVoiceChat] startListeningSegment failed', {
        kind,
        errName: err instanceof Error ? err.name : 'UnknownError',
      });
      if (kind === 'permission') {
        setFriendlyError(
          isBn
            ? 'মাইক্রোফোনের অনুমতি দেওয়া হয়নি। সেটিংস থেকে অনুমতি দাও।'
            : 'Microphone permission denied. Please allow microphone access.'
        );
      } else if (kind === 'no_device') {
        setFriendlyError(
          isBn
            ? 'এই ডিভাইসে কোনো মাইক্রোফোন পাওয়া যায়নি।'
            : 'No microphone was found on this device.'
        );
      } else if (kind === 'busy') {
        setFriendlyError(
          isBn
            ? 'মাইক্রোফোন অন্য অ্যাপে ব্যবহৃত হচ্ছে। সেটি বন্ধ করে চেষ্টা করো।'
            : 'Microphone is busy in another app. Close it and try again.'
        );
      } else if (kind === 'unsupported') {
        setFriendlyError(
          isBn
            ? 'এই ডিভাইসে মাইক্রোফোন সাপোর্ট করে না।'
            : 'Microphone is not supported on this device.'
        );
      } else {
        setFriendlyError(
          isBn
            ? 'মাইক্রোফোন চালু করা যায়নি। আবার চেষ্টা করো।'
            : 'Could not start microphone. Please try again.'
        );
      }
      setIsMuted(true);
      onMicActivityChangeRef.current?.(false);
    }
  }, [isOpen, isOnline, isBn, isLimitExhausted, transcribeAndSend, stopRecordingSegment]);

  // Orchestrate listening lifecycle: pause during AI reply, resume when done, stop on mute/close/background
  useEffect(() => {
    if (!isOpen) {
      setFriendlyError(null);
      releaseAllMic();
      return;
    }

    if (isMuted) {
      releaseAllMic();
      return;
    }

    if (isThinking || isTyping || isTranscribing) {
      // Do NOT record while answer is being produced
      stopRecordingSegment(true);
      onMicActivityChangeRef.current?.(false);
      return;
    }

    void startListeningSegment();
  }, [
    isOpen,
    isMuted,
    isThinking,
    isTyping,
    isTranscribing,
    releaseAllMic,
    stopRecordingSegment,
    startListeningSegment,
  ]);

  // Stop microphone when page goes to background or unmounts
  useEffect(() => {
    unmountedRef.current = false;
    const onVisibility = () => {
      if (document.hidden) {
        setIsMuted(true);
        releaseAllMic();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      unmountedRef.current = true;
      document.removeEventListener('visibilitychange', onVisibility);
      releaseAllMic();
    };
  }, [releaseAllMic]);

  // Hardware/browser back button closes voice chat cleanly via centralized back stack
  useEffect(() => {
    if (!isOpen) return;
    startedAtRef.current = Date.now();
    if (typeof window === 'undefined') {
      return;
    }
    let closedByBack = false;
    const token = backNavigationStack.push({
      subViewName: 'glory-voice-chat',
      onBack: () => {
        closedByBack = true;
        releaseAllMic();
        const dur = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
        onClose({ durationSec: dur });
      },
    });
    return () => {
      if (!closedByBack) {
        backNavigationStack.remove(token);
      }
    };
  }, [isOpen, onClose, releaseAllMic]);

  if (!isOpen) return null;

  const handleCloseClick = () => {
    releaseAllMic();
    const durationSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    onClose({ durationSec });
  };

  const handleToggleMute = () => {
    void tryResumeAudioContext(audioCtxRef.current);
    if (!isMuted) {
      const rec = recorderRef.current;
      const ctxSuspended = audioCtxRef.current?.state !== 'running' || !analyserRef.current;
      if (rec && rec.state === 'recording' && (ctxSuspended || hasSpokenRef.current)) {
        stopRecordingSegment(false, true);
      }
      setIsMuted(true);
    } else {
      setFriendlyError(null);
      setIsMuted(false);
    }
  };

  const waveMode: GloryVoiceWaveMode = isMuted
    ? 'muted'
    : isTranscribing || isThinking || isTyping
      ? 'processing'
      : 'listening';

  const micPulseScale =
    prefersReducedMotion || isMuted || isTranscribing || isThinking || isTyping
      ? 1
      : 1 + Math.min(0.09, micLevel * 0.11);

  const statusText = isTranscribing
    ? isBn
      ? 'বুঝে নিচ্ছি…'
      : 'Processing…'
    : isThinking || isTyping
      ? isBn
        ? 'ভাবছি…'
        : 'Thinking…'
      : isMuted
        ? isBn
          ? 'মিউট করা আছে'
          : 'Muted'
        : isBn
          ? 'শুনছি…'
          : 'Listening…';

  return (
    <section
      aria-label={isBn ? 'ভয়েস চ্যাট' : 'Voice chat'}
      className="relative w-full h-full flex flex-col overflow-visible bg-[var(--background)] text-[var(--text)]"
      onPointerDown={() => {
        void tryResumeAudioContext(audioCtxRef.current);
      }}
      style={{
        paddingTop:
          'var(--glory-top-clearance, calc(var(--safe-area-top, env(safe-area-inset-top, 0px)) + 20px + clamp(76px, 21.5vw, 96px) + 12px))',
      }}
    >
      {/* Full-width bottom soft radial glow (35-40% screen height, behind buttons and status text) */}
      <GloryVoiceWaveCanvas
        analyser={analyserNode}
        mode={waveMode}
        isLight={isLight}
        reducedMotion={Boolean(prefersReducedMotion)}
      />

      {/* Top-right menu button aligned with main top bar, sitting behind the shared fixed character */}
      <header
        className="absolute top-0 left-0 right-0 z-50 flex items-center justify-end px-4 md:px-7 pointer-events-none"
        style={{
          minHeight: 'calc(46px + var(--safe-area-top, env(safe-area-inset-top, 0px)) + 2px)',
          paddingTop: 'calc(var(--safe-area-top, env(safe-area-inset-top, 0px)) + 6px)',
          paddingBottom: '4px',
        }}
      >
        <div className="pointer-events-auto">
          <GloryMenuButton
            onClick={onOpenMenu}
            ariaLabel={isBn ? 'মেনু' : 'Menu'}
            ariaExpanded={false}
          />
        </div>
      </header>

      {/* Middle Scrollable Conversation (cleanly below fixed top-center character with top edge fade) */}
      <div
        className="flex-1 min-h-0 overflow-y-auto px-4 md:px-8 pt-3 pb-4 z-10"
        style={{
          WebkitMaskImage: 'linear-gradient(to bottom, transparent 0px, #000 14px, #000 100%)',
          maskImage: 'linear-gradient(to bottom, transparent 0px, #000 14px, #000 100%)',
        }}
      >
        <div className="max-w-2xl mx-auto flex flex-col gap-4">
          {renderedConversation}
          {thinkingIndicator}
          {streamingIndicator}
          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Bottom Area: One Status Line + Centered Balanced Pair (Mic & Close) */}
      <div
        className="relative shrink-0 pt-5 pb-6 px-5 z-20"
        style={{
          paddingBottom: 'calc(24px + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
        }}
      >
        {/* Friendly Error or Single Status Line */}
        <div className="relative z-10 flex flex-col items-center mb-4 gap-1.5">
          {friendlyError && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface)] border border-[var(--danger)] text-[var(--danger)] text-xs font-medium">
              <AlertCircle size={13} />
              <span>{friendlyError}</span>
            </div>
          )}
          <span
            className="text-[13px] font-medium select-none"
            style={{ color: isLight ? '#223A5E' : '#DCE5F0' }}
          >
            {statusText}
          </span>
        </div>

        {/* Bottom Controls: ONLY Microphone (current glass style & action) and Close (X) as centered pair */}
        <div className="relative z-10 flex items-center justify-center gap-6">
          <button
            type="button"
            onPointerDown={() => {
              void tryResumeAudioContext(audioCtxRef.current);
            }}
            onClick={handleToggleMute}
            aria-label={
              isMuted
                ? isBn
                  ? 'মাইক্রোফোন চালু করুন'
                  : 'Resume listening'
                : isBn
                  ? 'মাইক্রোফোন বিরতি দিন'
                  : 'Pause listening'
            }
            aria-pressed={!isMuted}
            className="w-16 h-16 rounded-full inline-flex items-center justify-center cursor-pointer transition-transform duration-100"
            style={{
              transform: `scale(${micPulseScale.toFixed(3)})`,
              background: isLight
                ? 'linear-gradient(180deg, rgba(255, 255, 255, 0.78) 0%, rgba(235, 243, 255, 0.52) 100%)'
                : 'linear-gradient(180deg, rgba(30, 48, 84, 0.62) 0%, rgba(17, 24, 39, 0.50) 100%)',
              backdropFilter: 'blur(18px) saturate(160%)',
              WebkitBackdropFilter: 'blur(18px) saturate(160%)',
              border: isLight
                ? '1px solid rgba(255, 255, 255, 0.84)'
                : '1px solid rgba(255, 255, 255, 0.24)',
              boxShadow: isLight
                ? 'inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 8px 24px rgba(58, 103, 176, 0.22)'
                : 'inset 0 1px 0 rgba(255, 255, 255, 0.26), 0 8px 26px rgba(91, 155, 255, 0.26)',
              color: isLight ? '#223A5E' : '#FFFFFF',
            }}
          >
            {isMuted ? <MicOff size={25} /> : <Mic size={26} />}
          </button>

          <button
            type="button"
            onClick={handleCloseClick}
            aria-label={isBn ? 'ভয়েস চ্যাট বন্ধ করুন' : 'Close voice chat'}
            className="w-13 h-13 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text)] inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>
      </div>
    </section>
  );
}

export default GloryVoiceChatScreen;
