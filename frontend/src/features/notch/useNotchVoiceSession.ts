"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { resolveApiUrl } from "@/lib/backendUrl";
import { getOrCreateGuestId } from "@/lib/guestId";
import { supabase } from "@/lib/supabaseClient";
import type { AgentMessage } from "@/types/aiAgent";
import {
  createVoiceSession,
  type CreateVoiceSessionOptions,
  type VoiceSessionController,
  type VoiceSessionState,
} from "./voice-kit/voice-session";

export interface VoiceDiagnosticEntry {
  ts: string;
  stage:
    | "mic_permission"
    | "audio_stream"
    | "loudness"
    | "transcript"
    | "request"
    | "reply"
    | "state"
    | "error";
  detail: string;
  data?: Record<string, unknown>;
}

const VOICE_RMS_THRESHOLD = 0.009;
const CHUNK_PAUSE_FLUSH_MS = 700;
const MIN_AUDIO_BYTES = 400;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const AUDIO_BITRATE_BPS = 28_000;
const MAX_DIAGNOSTIC_LOGS = 80;

const PREFERRED_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/ogg",
  "audio/mp4",
  "audio/aac",
];

function pickSupportedMimeType(): string {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") return "";
  if (typeof MediaRecorder.isTypeSupported !== "function") return "";
  for (const mime of PREFERRED_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {}
  }
  return "";
}

function extensionForMime(mime: string): string {
  const base = (mime || "").split(";")[0].trim().toLowerCase();
  if (base.includes("ogg") || base.includes("opus")) return "ogg";
  if (base.includes("mp4") || base.includes("m4a")) return "m4a";
  if (base.includes("aac")) return "aac";
  if (base.includes("wav")) return "wav";
  return "webm";
}

async function buildVoiceHeaders(lang: "bn" | "en"): Promise<Record<string, string>> {
  let token = "";
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    token = session?.access_token || "";
  } catch {}
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    "x-guest-id": getOrCreateGuestId(),
    "x-app-lang": lang,
  };
}

export interface UseNotchVoiceSessionOptions {
  isOpen: boolean;
  isBn: boolean;
  isOnline: boolean;
  isLimitExhausted: boolean;
  onCreateNewChat: () => Promise<string> | string;
  onAskAi: (chatId: string, text: string, signal: AbortSignal) => Promise<AgentMessage | undefined>;
  onCommitReply: (chatId: string, userText: string, reply: AgentMessage, signal: AbortSignal) => Promise<void>;
  onErrorNotice?: (message: string) => void;
}

export function useNotchVoiceSession({
  isOpen,
  isBn,
  isOnline,
  isLimitExhausted,
  onCreateNewChat,
  onAskAi,
  onCommitReply,
  onErrorNotice,
}: UseNotchVoiceSessionOptions) {
  const [sessionState, setSessionState] = useState<VoiceSessionState>("off");
  const [rmsLevel, setRmsLevel] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [logs, setLogs] = useState<VoiceDiagnosticEntry[]>([]);

  const sessionRef = useRef<VoiceSessionController | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pendingNewChatRef = useRef(true);
  const activeVoiceChatIdRef = useRef<string>("");
  const lastSubmittedUserTextRef = useRef<string>("");
  const unmountedRef = useRef(false);

  const isBnRef = useRef(isBn);
  const isOnlineRef = useRef(isOnline);
  const isLimitExhaustedRef = useRef(isLimitExhausted);
  const onCreateNewChatRef = useRef(onCreateNewChat);
  const onAskAiRef = useRef(onAskAi);
  const onCommitReplyRef = useRef(onCommitReply);
  const onErrorNoticeRef = useRef(onErrorNotice);

  isBnRef.current = isBn;
  isOnlineRef.current = isOnline;
  isLimitExhaustedRef.current = isLimitExhausted;
  onCreateNewChatRef.current = onCreateNewChat;
  onAskAiRef.current = onAskAi;
  onCommitReplyRef.current = onCommitReply;
  onErrorNoticeRef.current = onErrorNotice;

  const pushLog = useCallback(
    (
      stage: VoiceDiagnosticEntry["stage"],
      detail: string,
      data?: Record<string, unknown>
    ) => {
      const entry: VoiceDiagnosticEntry = {
        ts: new Date().toISOString(),
        stage,
        detail,
        ...(data ? { data } : {}),
      };
      console.info(`[FocentiaVoice:${stage}]`, detail, data || "");
      if (typeof window !== "undefined") {
        const w = window as unknown as { __focentiaVoiceLogs?: VoiceDiagnosticEntry[] };
        const arr = Array.isArray(w.__focentiaVoiceLogs) ? [...w.__focentiaVoiceLogs, entry] : [entry];
        if (arr.length > MAX_DIAGNOSTIC_LOGS) arr.splice(0, arr.length - MAX_DIAGNOSTIC_LOGS);
        w.__focentiaVoiceLogs = arr;
      }
      if (!unmountedRef.current) {
        setLogs((prev) => [...prev.slice(-(MAX_DIAGNOSTIC_LOGS - 1)), entry]);
      }
    },
    []
  );

  const clearVolatileLogs = useCallback(() => {
    if (typeof window !== "undefined") {
      const w = window as unknown as { __focentiaVoiceLogs?: VoiceDiagnosticEntry[] };
      w.__focentiaVoiceLogs = [];
    }
    if (!unmountedRef.current) {
      setLogs([]);
    }
  }, []);

  // Shared-stream MediaRecorder STT adapter obeying voice-session.js { start, stop, restart }
  const sttControllerRef = useRef<{
    stream: MediaStream | null;
    onText: ((fullSegmentText: string, isFinal?: boolean) => void) | null;
    recorder: MediaRecorder | null;
    chunks: Blob[];
    mimeType: string;
    segmentText: string;
    generation: number;
    heardSpeechInChunk: boolean;
    silenceStartMs: number;
    activeUploads: number;
    pendingUploadResolvers: Array<() => void>;
    stopped: boolean;
    startChunkRecorder: () => void;
    flushChunk: () => void;
    flush: () => Promise<void>;
    waitForPending: () => Promise<void>;
    feedRms: (rms: number) => void;
    start: (stream: MediaStream, cb: (fullSegmentText: string, isFinal?: boolean) => void) => void;
    stop: () => void;
    restart: () => void;
  } | null>(null);

  if (!sttControllerRef.current) {
    const ctrl = {
      stream: null as MediaStream | null,
      onText: null as ((fullSegmentText: string, isFinal?: boolean) => void) | null,
      recorder: null as MediaRecorder | null,
      chunks: [] as Blob[],
      mimeType: "audio/webm",
      segmentText: "",
      generation: 0,
      heardSpeechInChunk: false,
      silenceStartMs: 0,
      activeUploads: 0,
      pendingUploadResolvers: [] as Array<() => void>,
      stopped: true,

      startChunkRecorder() {
        const s = ctrl.stream;
        if (!s || ctrl.stopped || typeof MediaRecorder === "undefined") return;
        try {
          const mime = pickSupportedMimeType();
          const rec = new MediaRecorder(
            s,
            mime
              ? { mimeType: mime, audioBitsPerSecond: AUDIO_BITRATE_BPS }
              : { audioBitsPerSecond: AUDIO_BITRATE_BPS }
          );
          const localChunks: Blob[] = [];
          const recMime = rec.mimeType || mime || "audio/webm";
          ctrl.mimeType = recMime;
          ctrl.recorder = rec;
          ctrl.chunks = localChunks;
          ctrl.heardSpeechInChunk = false;
          ctrl.silenceStartMs = 0;

          const chunkGen = ctrl.generation;
          rec.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              localChunks.push(ev.data);
            }
          };
          rec.onerror = (ev) => {
            const errName = (ev as { error?: { message?: string } })?.error?.message || "MediaRecorder error";
            pushLog("error", `MediaRecorder failed: ${errName}`);
            setErrorMsg(
              isBnRef.current
                ? `অডিও রেকর্ড সমস্যা: ${errName}`
                : `Audio recorder error: ${errName}`
            );
          };
          rec.onstop = () => {
            if (ctrl.stopped || chunkGen !== ctrl.generation || localChunks.length === 0) {
              pushLog("transcript", "Skipped empty stopped chunk", {
                stopped: ctrl.stopped,
                chunks: localChunks.length,
              });
              return;
            }
            const blob = new Blob(localChunks, { type: recMime });
            if (blob.size < MIN_AUDIO_BYTES) {
              pushLog("transcript", "Skipped tiny tail chunk", { bytes: blob.size });
              return;
            }
            if (blob.size > MAX_AUDIO_BYTES) {
              pushLog("transcript", "Skipped oversized chunk", { bytes: blob.size });
              setErrorMsg(
                isBnRef.current
                  ? `অডিওটি খুব বড় (${blob.size} bytes), একটু ছোট করে বলো।`
                  : `Audio clip too large (${blob.size} bytes), please speak shorter.`
              );
              return;
            }
            void uploadChunk(blob, recMime, chunkGen);
          };
          rec.start(100);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          pushLog("error", `Could not start MediaRecorder on shared stream: ${msg}`);
          setErrorMsg(msg);
        }
      },

      flushChunk() {
        const rec = ctrl.recorder;
        ctrl.recorder = null;
        if (rec && rec.state !== "inactive") {
          try {
            rec.stop();
          } catch {}
        }
        // Immediately start next recorder on SAME stream so continuous speech is never missed
        ctrl.startChunkRecorder();
      },

      flush() {
        const rec = ctrl.recorder;
        if (!ctrl.heardSpeechInChunk || !rec || rec.state === "inactive") {
          return Promise.resolve();
        }
        ctrl.heardSpeechInChunk = false;
        ctrl.silenceStartMs = 0;
        ctrl.recorder = null;
        return new Promise<void>((resolve) => {
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const fallback = setTimeout(done, 1200);
          const origOnStop = rec.onstop;
          rec.onstop = (ev: Event) => {
            clearTimeout(fallback);
            try {
              origOnStop?.call(rec, ev);
            } catch {}
            done();
          };
          try {
            rec.stop();
          } catch {
            clearTimeout(fallback);
            done();
          }
          if (!ctrl.stopped && ctrl.stream) {
            ctrl.startChunkRecorder();
          }
        });
      },

      waitForPending() {
        if (ctrl.activeUploads <= 0) {
          return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
          const timeout = setTimeout(resolve, 15_000);
          ctrl.pendingUploadResolvers.push(() => {
            clearTimeout(timeout);
            resolve();
          });
        });
      },

      feedRms(rms: number) {
        if (ctrl.stopped || !ctrl.stream) return;
        const now = performance.now();
        if (rms > VOICE_RMS_THRESHOLD) {
          ctrl.heardSpeechInChunk = true;
          ctrl.silenceStartMs = 0;
          return;
        }
        if (ctrl.heardSpeechInChunk) {
          if (!ctrl.silenceStartMs) {
            ctrl.silenceStartMs = now;
          } else if (now - ctrl.silenceStartMs >= CHUNK_PAUSE_FLUSH_MS) {
            ctrl.heardSpeechInChunk = false;
            ctrl.silenceStartMs = 0;
            ctrl.flushChunk();
          }
        }
      },

      start(stream: MediaStream, cb: (fullSegmentText: string, isFinal?: boolean) => void) {
        ctrl.stop();
        ctrl.stopped = false;
        ctrl.stream = stream;
        ctrl.onText = cb;
        ctrl.segmentText = "";
        ctrl.generation += 1;
        const tracks = stream.getAudioTracks();
        pushLog("audio_stream", "Stream ready and shared between AnalyserNode and STT", {
          trackCount: tracks.length,
          tracks: tracks.map((t) => ({
            label: t.label || "mic",
            enabled: t.enabled,
            muted: t.muted,
            readyState: t.readyState,
            sampleRate: t.getSettings?.().sampleRate,
          })),
        });
        ctrl.startChunkRecorder();
      },

      restart() {
        ctrl.generation += 1;
        ctrl.segmentText = "";
        ctrl.heardSpeechInChunk = false;
        ctrl.silenceStartMs = 0;
        const rec = ctrl.recorder;
        ctrl.recorder = null;
        if (rec && rec.state !== "inactive") {
          try {
            rec.ondataavailable = null;
            rec.onstop = null;
            rec.onerror = null;
            rec.stop();
          } catch {}
        }
        ctrl.chunks = [];
        if (!ctrl.stopped && ctrl.stream) {
          ctrl.startChunkRecorder();
        }
      },

      stop() {
        ctrl.stopped = true;
        ctrl.generation += 1;
        ctrl.segmentText = "";
        ctrl.heardSpeechInChunk = false;
        ctrl.silenceStartMs = 0;
        const rec = ctrl.recorder;
        ctrl.recorder = null;
        if (rec && rec.state !== "inactive") {
          try {
            rec.ondataavailable = null;
            rec.onstop = null;
            rec.onerror = null;
            rec.stop();
          } catch {}
        }
        ctrl.chunks = [];
        ctrl.stream = null;
        if (ctrl.pendingUploadResolvers.length > 0) {
          const waiters = ctrl.pendingUploadResolvers.splice(0, ctrl.pendingUploadResolvers.length);
          for (const resolve of waiters) resolve();
        }
      },
    };

    const uploadChunk = async (blob: Blob, mimeType: string, chunkGen: number) => {
      ctrl.activeUploads += 1;
      if (!unmountedRef.current) setIsTranscribing(true);
      const t0 = performance.now();
      try {
        const lang: "bn" | "en" = isBnRef.current ? "bn" : "en";
        const form = new FormData();
        form.append("file", blob, `notch-voice.${extensionForMime(mimeType)}`);
        form.append("lang", lang);
        const headers = await buildVoiceHeaders(lang);
        pushLog("transcript", "Uploading speech chunk to /api/glory/transcribe", {
          bytes: blob.size,
          mimeType,
        });

        const res = await fetch(resolveApiUrl("/api/glory/transcribe"), {
          method: "POST",
          headers,
          body: form,
        });
        const data = await res.json().catch(() => ({}));
        const latencyMs = Math.round(performance.now() - t0);

        if (ctrl.stopped) {
          pushLog("transcript", "Dropped transcript chunk after stop", { latencyMs });
          return;
        }
        // Only drop stale chunks if user explicitly aborted (NOT on normal send restart)
        if (chunkGen < ctrl.generation - 1) {
          pushLog("transcript", "Dropped old transcript chunk", { latencyMs });
          return;
        }

        if (!res.ok) {
          const detail =
            typeof data?.error === "string" && data.error.trim()
              ? data.error.trim()
              : `HTTP ${res.status} from transcribe`;
          pushLog("error", `STT HTTP failure: ${detail}`, { status: res.status, latencyMs });
          if (!unmountedRef.current) setErrorMsg(detail);
          onErrorNoticeRef.current?.(detail);
          return;
        }

        const clean =
          typeof data?.text === "string" ? data.text.normalize("NFC").trim() : "";
        if (!clean || data?.isSilence) {
          pushLog("transcript", "STT returned silence/empty chunk", { latencyMs });
          return;
        }

        ctrl.segmentText = ctrl.segmentText ? `${ctrl.segmentText} ${clean}`.trim() : clean;
        pushLog("transcript", "Transcript received", {
          latencyMs,
          text: clean,
          segmentChars: ctrl.segmentText.length,
        });
        if (!unmountedRef.current) setErrorMsg(null);
        ctrl.onText?.(ctrl.segmentText, true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        pushLog("error", `STT network error: ${msg}`);
        if (!unmountedRef.current) {
          setErrorMsg(
            isBnRef.current
              ? `ভয়েস বুঝতে সমস্যা হয়েছে: ${msg}`
              : `Voice transcription error: ${msg}`
          );
        }
      } finally {
        ctrl.activeUploads = Math.max(0, ctrl.activeUploads - 1);
        if (ctrl.activeUploads === 0 && ctrl.pendingUploadResolvers.length > 0) {
          const waiters = ctrl.pendingUploadResolvers.splice(0, ctrl.pendingUploadResolvers.length);
          for (const resolve of waiters) resolve();
        }
        if (!unmountedRef.current && ctrl.activeUploads === 0) {
          setIsTranscribing(false);
        }
      }
    };

    sttControllerRef.current = ctrl;
  }

  const lastLoudnessLogAtRef = useRef(0);

  const primeAudioContext = useCallback(() => {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      let ctx = audioCtxRef.current;
      if (!ctx || ctx.state === "closed") {
        ctx = new AudioCtx();
        audioCtxRef.current = ctx;
      }
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  }, []);

  const ensureSession = useCallback((): VoiceSessionController => {
    if (sessionRef.current) return sessionRef.current;

    const stt = sttControllerRef.current!;
    const sessionOptions = {
      stt,
      audioCtx: () => audioCtxRef.current,
      resumeAudio: async (ctx: AudioContext) => {
        if (ctx && ctx.state === "suspended") {
          await ctx.resume().catch(() => {});
        }
      },
      newChat: async () => {
        if (pendingNewChatRef.current || !activeVoiceChatIdRef.current) {
          pendingNewChatRef.current = false;
          const freshId = await onCreateNewChatRef.current();
          activeVoiceChatIdRef.current = freshId;
          pushLog("state", "Started NEW empty voice chat", { chatId: freshId });
          return freshId;
        }
        pushLog("state", "Resuming existing voice card chat", {
          chatId: activeVoiceChatIdRef.current,
        });
        return activeVoiceChatIdRef.current;
      },
      ask: async (chatId, text, signal) => {
        lastSubmittedUserTextRef.current = text;
        pushLog("request", "Sending voice question to Glory AI", {
          chatId,
          chars: text.length,
          text,
        });
        const reply = await onAskAiRef.current(chatId, text, signal);
        if (signal.aborted) {
          pushLog("request", "AI request aborted because user spoke again", { chatId });
          throw new DOMException("Aborted", "AbortError");
        }
        pushLog("reply", "AI reply received", {
          chatId,
          chars: reply?.content?.length || 0,
          preview: (reply?.content || "").slice(0, 120),
        });
        return reply;
      },
      onReply: async (chatId, reply, signal) => {
        if (!reply || signal.aborted) {
          pushLog("reply", "Skipping aborted reply commit", { chatId });
          return;
        }
        await onCommitReplyRef.current(
          chatId,
          lastSubmittedUserTextRef.current,
          reply,
          signal
        );
        if (!signal.aborted && !unmountedRef.current) {
          setLiveTranscript("");
          pushLog("reply", "Committed voice reply to chat", {
            chatId,
            replyId: reply.id,
          });
        }
      },
      onState: (nextState) => {
        pushLog("state", `Voice state -> ${nextState}`);
        if (!unmountedRef.current) {
          setSessionState(nextState);
          if (nextState === "off") {
            setRmsLevel(0);
          }
        }
      },
      onUserText: (combinedText) => {
        if (!unmountedRef.current) {
          setLiveTranscript(combinedText);
        }
      },
      onLevel: (rms) => {
        stt.feedRms(rms);
        if (!unmountedRef.current) {
          setRmsLevel(rms);
        }
        const now = performance.now();
        if (now - lastLoudnessLogAtRef.current >= 1000) {
          lastLoudnessLogAtRef.current = now;
          pushLog("loudness", `rms=${rms.toFixed(4)}`, {
            rms: Number(rms.toFixed(4)),
            threshold: VOICE_RMS_THRESHOLD,
            speaking: rms > VOICE_RMS_THRESHOLD,
          });
        }
      },
      onError: (msg) => {
        if (!msg) {
          if (!unmountedRef.current) setErrorMsg(null);
          return;
        }
        pushLog("error", msg);
        if (!unmountedRef.current) {
          setErrorMsg(msg);
        }
        onErrorNoticeRef.current?.(msg);
      },
    } as CreateVoiceSessionOptions<AgentMessage | undefined> & {
      audioCtx: () => AudioContext | null;
      resumeAudio: (ctx: AudioContext) => Promise<void>;
    };
    const created = createVoiceSession<AgentMessage | undefined>(sessionOptions);

    sessionRef.current = created;
    return created;
  }, [pushLog]);

  const startWithChecks = useCallback(
    async (forceNewChat: boolean) => {
      if (!isOnlineRef.current || (typeof navigator !== "undefined" && navigator.onLine === false)) {
        const msg = isBnRef.current ? "ইন্টারনেট সংযোগ নেই।" : "No internet connection.";
        pushLog("error", msg);
        setErrorMsg(msg);
        return;
      }
      if (isLimitExhaustedRef.current) {
        const msg = isBnRef.current ? "আজকের ব্যবহারের সীমা শেষ।" : "Daily usage limit reached.";
        pushLog("error", msg);
        setErrorMsg(msg);
        return;
      }
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      ) {
        const msg = isBnRef.current
          ? "এই ডিভাইস বা ব্রাউজারে মাইক্রোফোন সাপোর্ট করে না।"
          : "Microphone is not supported on this browser/device.";
        pushLog("mic_permission", msg, { supported: false });
        setErrorMsg(msg);
        return;
      }

      try {
        const permStatus = await navigator.permissions?.query?.({
          name: "microphone" as PermissionName,
        });
        pushLog("mic_permission", `Permission query: ${permStatus?.state || "unknown"}`, {
          state: permStatus?.state || "unknown",
        });
      } catch {
        pushLog("mic_permission", "Permission query API unavailable; requesting getUserMedia");
      }

      pendingNewChatRef.current = forceNewChat;
      if (forceNewChat) {
        activeVoiceChatIdRef.current = "";
        setLiveTranscript("");
        lastSubmittedUserTextRef.current = "";
      }
      setErrorMsg(null);
      const sess = ensureSession();
      if (sess.state !== "off") {
        sess.stop();
      }
      await sess.start();
    },
    [ensureSession, pushLog]
  );

  // Open / close Voice Card lifecycle
  useEffect(() => {
    if (!isOpen) {
      sessionRef.current?.stop();
      pendingNewChatRef.current = true;
      activeVoiceChatIdRef.current = "";
      lastSubmittedUserTextRef.current = "";
      setLiveTranscript("");
      setErrorMsg(null);
      setIsTranscribing(false);
      setRmsLevel(0);
      clearVolatileLogs();
      return;
    }

    // Opening the Voice Card ALWAYS opens a NEW empty chat
    void startWithChecks(true);
  }, [isOpen, startWithChecks, clearVolatileLogs]);

  useEffect(() => {
    unmountedRef.current = false;
    const onVis = () => {
      if (document.hidden && sessionRef.current && sessionRef.current.state !== "off") {
        pushLog("state", "Page hidden -> stopping mic cleanly");
        sessionRef.current.stop();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      unmountedRef.current = true;
      document.removeEventListener("visibilitychange", onVis);
      sessionRef.current?.stop();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close().catch(() => {});
      }
      audioCtxRef.current = null;
      clearVolatileLogs();
    };
  }, [clearVolatileLogs, pushLog]);

  const toggleMic = useCallback(() => {
    primeAudioContext();
    const sess = ensureSession();
    if (sess.state === "off") {
      // Restarting inside the SAME open card after 15s auto-off continues that chat
      void startWithChecks(false);
    } else {
      pushLog("state", "User tapped mic to turn mic off cleanly");
      sess.stop();
    }
  }, [ensureSession, primeAudioContext, pushLog, startWithChecks]);

  const shutOff = useCallback(() => {
    sessionRef.current?.stop();
    pendingNewChatRef.current = true;
    activeVoiceChatIdRef.current = "";
    lastSubmittedUserTextRef.current = "";
    setLiveTranscript("");
    setErrorMsg(null);
    clearVolatileLogs();
  }, [clearVolatileLogs]);

  return {
    sessionState,
    rmsLevel,
    isListening: sessionState === "listening" || sessionState === "starting",
    isPaused: isOpen && sessionState === "off",
    isTranscribing,
    liveTranscript,
    errorMsg,
    logs,
    primeAudioContext,
    toggleMic,
    shutOff,
  };
}
