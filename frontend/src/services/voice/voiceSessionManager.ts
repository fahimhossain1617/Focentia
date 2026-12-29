/**
 * voiceSessionManager.ts — Focentia Unified Voice-to-Text Engine
 *
 * Captures audio via getUserMedia + MediaRecorder (Opus 56 kbps, 48-64 kbps range),
 * drives real-time RMS AnalyserNode waveform without synthetic loops,
 * preserves natural pauses (up to 5+ minutes continuous speech), captures a 300ms tail on stop,
 * keeps recorded audio in memory until text is inserted (so Retry never loses speech),
 * handles Android WebView permission/denial/interruption lifecycle cleanly,
 * and posts to the unified POST /api/transcribe endpoint using absolute URL in native APK.
 */

import { isNativePlatform, resolveApiUrl } from "@/lib/backendUrl";
import { supabase } from "@/lib/supabaseClient";
import {
  loadSavedVoiceLangMode,
  normalizeVoiceLangMode,
  saveVoiceLangMode,
  type SupportedSpeechLang,
  type VoiceLangMode,
} from "./voiceLang";

export type { SupportedSpeechLang, VoiceLangMode };

export type VoiceState =
  | "IDLE"
  | "STARTING"
  | "LISTENING"
  | "TRANSCRIBING"
  | "PAUSED"
  | "ERROR";

export type VoiceErrorKind =
  | "offline"
  | "unsupported"
  | "permission"
  | "no_mic"
  | "mic_busy"
  | "daily_limit"
  | "rate_limit"
  | "timeout"
  | "too_large"
  | "server";

export interface HeldAudioSegment {
  seq: number;
  blob: Blob;
  mimeType: string;
  ext: string;
  durationSec: number;
  hasSpeech: boolean;
}

export interface VoiceTranscriptionMeta {
  text: string;
  detectedLanguage: string;
  provider: string;
}

export interface VoiceSessionCallbacks {
  onTranscriptReady?: (result: VoiceTranscriptionMeta) => void;
  onStateChange?: (state: VoiceState) => void;
  onAnalyserChange?: (analyser: AnalyserNode | null) => void;
  onMediaStreamChange?: (stream: MediaStream | null) => void;
  onError?: (errorMessage: string, kind: VoiceErrorKind, canRetry: boolean) => void;
}

// ── Audio Capture & Segmentation Constants ──
const AUDIO_BITRATE_BPS = 32_000; // 32 kbps Opus mono 16kHz (~4 KB/s for fast mobile upload)
const STOP_TAIL_MS = 130; // Short tail on stop so final syllable isn't clipped while keeping stop snappy
const SPEECH_RMS_THRESHOLD = 0.004; // Gentle threshold purely to skip pure-silence recordings
const MIN_SPEECH_FRAMES = 2;
const MIN_AUDIO_BLOB_BYTES = 600;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB server limit
// Pause-split chunking during recording so only the last short tail chunk remains at Stop
const CHUNK_MIN_SPEECH_MS = 2_200; // Wait at least 2.2s before splitting on pause
const CHUNK_PAUSE_SPLIT_MS = 420; // Natural pause threshold to stream completed chunk in background
const CHUNK_SOFT_MAX_MS = 8_500; // Soft cap: split on any brief >= 180ms dip
const CHUNK_MICRO_PAUSE_MS = 180;
const CHUNK_HARD_MAX_MS = 12_000; // Hard cap: split every 12s even during continuous speech
const LONG_SEGMENT_SOFT_BYTES = 2_800_000;
const VAD_POLL_MS = 45;
const FETCH_TIMEOUT_MS = 28_000;
const MAX_RECORDING_MS = 600_000; // 10-minute safety cap (>= 5 min required)

const MIME_CANDIDATES: Array<{ mimeType: string; ext: string }> = [
  { mimeType: "audio/webm;codecs=opus", ext: "webm" },
  { mimeType: "audio/webm", ext: "webm" },
  { mimeType: "audio/ogg;codecs=opus", ext: "ogg" },
  { mimeType: "audio/ogg", ext: "ogg" },
  { mimeType: "audio/mp4;codecs=mp4a.40.2", ext: "m4a" },
  { mimeType: "audio/mp4", ext: "m4a" },
];

function selectSupportedMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return { mimeType: "", ext: "webm" };
  }
  for (const candidate of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
        return candidate;
      }
    } catch {
      /* ignore */
    }
  }
  return { mimeType: "", ext: "webm" };
}

function extFromActualMime(mimeType: string, fallbackExt: string): { mimeType: string; ext: string } {
  const lower = (mimeType || "").toLowerCase();
  if (lower.includes("webm")) return { mimeType: mimeType || "audio/webm", ext: "webm" };
  if (lower.includes("ogg")) return { mimeType: mimeType || "audio/ogg", ext: "ogg" };
  if (lower.includes("mp4") || lower.includes("m4a")) {
    return { mimeType: mimeType || "audio/mp4", ext: "m4a" };
  }
  if (lower.includes("wav")) return { mimeType: mimeType || "audio/wav", ext: "wav" };
  if (lower.includes("mpeg") || lower.includes("mp3")) {
    return { mimeType: mimeType || "audio/mpeg", ext: "mp3" };
  }
  return { mimeType: mimeType || "audio/webm", ext: fallbackExt || "webm" };
}

import { getOrCreateGuestId } from "../../lib/guestId";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getGuestId(): string {
  return getOrCreateGuestId();
}

async function getAccessToken(): Promise<string> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token || "";
  } catch {
    return "";
  }
}

function isBnUi(mode: VoiceLangMode, uiLang?: string): boolean {
  return uiLang === "bn" || mode === "bn";
}

function getLocalizedError(mode: VoiceLangMode, kind: VoiceErrorKind, uiLang?: string): string {
  const bn = isBnUi(mode, uiLang);
  switch (kind) {
    case "offline":
      return bn
        ? "আপনি অফলাইনে আছেন। ইন্টারনেট ফিরে এলে Retry চাপুন।"
        : "You are offline. Tap Retry when back online.";
    case "unsupported":
      return bn
        ? "এই ডিভাইসে মাইক্রোফোন রেকর্ডিং সাপোর্ট করে না।"
        : "Microphone recording is not supported on this device.";
    case "permission":
      return bn
        ? "মাইক্রোফোনের অনুমতি দেওয়া হয়নি। সেটিংস থেকে অনুমতি দিয়ে আবার চেষ্টা করুন।"
        : "Microphone permission denied. Allow microphone access and try again.";
    case "no_mic":
      return bn
        ? "কোনো মাইক্রোফোন পাওয়া যায়নি।"
        : "No microphone found.";
    case "mic_busy":
      return bn
        ? "মাইক্রোফোনটি অন্য অ্যাপ ব্যবহার করছে। আবার চেষ্টা করুন।"
        : "Microphone is busy in another app. Try again.";
    case "daily_limit":
      return bn
        ? "আজকের ভয়েস টাইপিং সীমা শেষ হয়েছে।"
        : "Daily voice typing limit reached.";
    case "rate_limit":
      return bn
        ? "অনেক বেশি অনুরোধ হয়েছে, একটু পর Retry চাপুন।"
        : "Too many requests. Wait a moment and tap Retry.";
    case "timeout":
      return bn
        ? "ভয়েস প্রসেস করতে সময় বেশি লাগছে। Retry চাপুন।"
        : "Transcription timed out. Tap Retry.";
    case "too_large":
      return bn
        ? "অডিও অংশটি খুব বড় হয়ে গেছে। অনুগ্রহ করে ছোট করে বলুন।"
        : "Audio recording exceeded the upload size limit.";
    case "server":
    default:
      return bn
        ? "ট্রান্সক্রাইব করা যায়নি। Retry চাপুন।"
        : "Could not transcribe audio. Tap Retry.";
  }
}

export class VoiceSessionManager {
  private state: VoiceState = "IDLE";
  private languageMode: VoiceLangMode = "auto";
  private uiLang: string = "en";

  private epoch = 0;
  private isStarting = false;
  private isStopping = false;

  // Media & Web Audio AnalyserNode
  private mediaStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private vadBuffer: Uint8Array<ArrayBuffer> | null = null;
  private monitorTimer: ReturnType<typeof setInterval> | null = null;

  // Active MediaRecorder
  private recorder: MediaRecorder | null = null;
  private activeChunks: Blob[] = [];
  private activeBytes = 0;
  private selectedMime: { mimeType: string; ext: string } = { mimeType: "", ext: "webm" };
  private sessionStartMs = 0;
  private segmentStartMs = 0;
  private segmentLastSpeechMs = 0;
  private segmentSpeechFrames = 0;
  private segmentHasSpeech = false;
  private heardAnyNonZeroSample = false;
  private analyserWasSuspended = false;
  private isRotatingSegment = false;

  // Held audio segments in memory until text is inserted (enables Retry without re-speaking)
  private heldSegments: HeldAudioSegment[] = [];
  private completedSegmentTexts = new Map<number, string>();
  private backgroundChunkPromises = new Map<number, Promise<void>>();
  private chunkMetaBySeq = new Map<number, { provider: string; detectedLanguage: string }>();
  private cachedAuthToken: string = "";
  private cachedGuestId: string = "";
  private nextSeq = 0;
  private activeAbortControllers = new Set<AbortController>();
  private lastErrorKind: VoiceErrorKind | null = null;
  private lastErrorMessage: string | null = null;

  // Interruption / lifecycle listeners
  private lifecycleCleanup: (() => void) | null = null;
  private callbacks: VoiceSessionCallbacks = {};

  constructor(callbacks?: VoiceSessionCallbacks, _initialMode?: SupportedSpeechLang) {
    if (callbacks) {
      this.callbacks = callbacks;
    }
    this.languageMode = loadSavedVoiceLangMode("auto");
  }

  public setCallbacks(callbacks: VoiceSessionCallbacks) {
    this.callbacks = callbacks;
  }

  public setUiLang(uiLang: string) {
    this.uiLang = uiLang || "en";
  }

  public getState(): VoiceState {
    return this.state;
  }

  public getLanguageMode(): VoiceLangMode {
    return "auto";
  }

  public setLanguageMode(_mode: SupportedSpeechLang): void {
    this.languageMode = "auto";
    saveVoiceLangMode("auto");
  }

  public getAnalyserNode(): AnalyserNode | null {
    return this.analyserNode;
  }

  public getMediaStream(): MediaStream | null {
    return this.mediaStream;
  }

  public hasHeldAudio(): boolean {
    return this.heldSegments.length > 0;
  }

  public getLastError(): { message: string | null; kind: VoiceErrorKind | null } {
    return { message: this.lastErrorMessage, kind: this.lastErrorKind };
  }

  public isBrowserSupported(): boolean {
    if (typeof window === "undefined") return true;
    return Boolean(
      typeof navigator !== "undefined" &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === "function" &&
        typeof MediaRecorder !== "undefined"
    );
  }

  private setState(newState: VoiceState) {
    if (this.state === newState) return;
    this.state = newState;
    this.callbacks.onStateChange?.(newState);
  }

  private emitError(kind: VoiceErrorKind, customMessage?: string) {
    const message = customMessage || getLocalizedError(this.languageMode, kind, this.uiLang);
    this.lastErrorKind = kind;
    this.lastErrorMessage = message;
    this.setState("ERROR");
    this.callbacks.onError?.(message, kind, this.heldSegments.length > 0);
  }

  public discardHeldAudio(): void {
    this.heldSegments = [];
    this.completedSegmentTexts.clear();
    this.backgroundChunkPromises.clear();
    this.chunkMetaBySeq.clear();
    this.lastErrorKind = null;
    this.lastErrorMessage = null;
    if (this.state === "ERROR") {
      this.setState("IDLE");
    }
  }

  /**
   * Starts microphone capture and MediaRecorder BEFORE entering LISTENING state
   * so the first spoken syllable is never lost.
   */
  public async start(options?: {
    language?: SupportedSpeechLang;
    noiseSuppression?: boolean;
  }): Promise<void> {
    if (
      this.isStarting ||
      this.isStopping ||
      this.state === "LISTENING" ||
      this.state === "STARTING" ||
      this.state === "TRANSCRIBING"
    ) {
      return;
    }

    this.languageMode = "auto";

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.emitError("offline");
      return;
    }

    if (!this.isBrowserSupported()) {
      this.emitError("unsupported");
      return;
    }

    this.discardHeldAudio();
    this.releaseHardwareResources();
    this.cancelInFlightRequests();

    this.epoch += 1;
    const boundEpoch = this.epoch;
    this.isStarting = true;
    this.isStopping = false;
    this.nextSeq = 0;
    this.isRotatingSegment = false;
    this.heardAnyNonZeroSample = false;
    this.analyserWasSuspended = false;
    this.sessionStartMs = Date.now();

    this.setState("STARTING");

    // Pre-warm TLS/serverless connection and resolve auth token while mic opens
    const endpoint = resolveApiUrl("/api/transcribe");
    if (typeof fetch === "function" && (!isNativePlatform() || /^https?:\/\//i.test(endpoint))) {
      void fetch(endpoint, { method: "OPTIONS", keepalive: true }).catch(() => {});
    }
    this.cachedGuestId = getGuestId();
    void getAccessToken().then((tok) => {
      if (this.epoch === boundEpoch) this.cachedAuthToken = tok;
    });

    try {
      const allowNoiseSuppression =
        typeof options?.noiseSuppression === "boolean"
          ? options.noiseSuppression
          : typeof window !== "undefined" && localStorage.getItem("focentia_voice_ns") === "false"
          ? false
          : true;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: allowNoiseSuppression,
          autoGainControl: true,
        },
      });

      if (this.epoch !== boundEpoch || (this.state as VoiceState) !== "STARTING") {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
        this.isStarting = false;
        return;
      }

      this.mediaStream = stream;
      this.callbacks.onMediaStreamChange?.(stream);
      this.selectedMime = selectSupportedMime();

      this.setupAnalyser(stream, boundEpoch);
      const started = this.startSegmentRecorder(boundEpoch);
      this.isStarting = false;

      if (!started || this.epoch !== boundEpoch) {
        this.releaseHardwareResources();
        this.emitError("unsupported");
        return;
      }

      this.attachInterruptionListeners(stream, boundEpoch);
      // Enter LISTENING strictly AFTER MediaRecorder.start() has succeeded
      this.setState("LISTENING");
    } catch (err: unknown) {
      this.isStarting = false;
      if (this.epoch !== boundEpoch) return;

      this.releaseHardwareResources();
      const errName = err instanceof Error ? err.name : "";
      if (
        errName === "NotAllowedError" ||
        errName === "PermissionDeniedError" ||
        errName === "SecurityError"
      ) {
        this.emitError("permission");
      } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
        this.emitError("no_mic");
      } else if (errName === "NotReadableError" || errName === "TrackStartError") {
        this.emitError("mic_busy");
      } else {
        this.emitError("permission");
      }
    }
  }

  /**
   * Stops recording cleanly (with 300ms tail), releases microphone immediately,
   * and transcribes held audio. Keeps audio in memory on failure for Retry.
   */
  public async stop(): Promise<VoiceTranscriptionMeta | null> {
    if (this.state === "STARTING") {
      this.abort();
      return null;
    }
    if (this.state !== "LISTENING" || this.isStopping) {
      return null;
    }

    const tStop = performance.now();
    const boundEpoch = this.epoch;
    this.isStopping = true;
    this.detachInterruptionListeners();

    // Capture a short 130ms tail before stopping MediaRecorder so final consonant is preserved
    await sleep(STOP_TAIL_MS);
    if (this.epoch !== boundEpoch) {
      this.isStopping = false;
      return null;
    }
    const tTailDone = performance.now();

    const analyserBlockedOrSilent =
      this.analyserWasSuspended ||
      !this.heardAnyNonZeroSample ||
      this.audioContext == null ||
      this.audioContext.state !== "running";

    await this.stopAndCaptureActiveRecorder(boundEpoch);
    const tRecorderStopped = performance.now();
    // Release mic & AudioContext immediately after final chunk is captured
    this.releaseHardwareResources();

    if (this.epoch !== boundEpoch) {
      this.isStopping = false;
      return null;
    }

    // If zero speech was detected across all captured segments, discard cleanly and insert nothing
    // (unless AudioContext was suspended / analyser stayed all-zero in WebView, in which case send valid blobs)
    const hasValidBlob = this.heldSegments.some((seg) => seg.blob.size >= MIN_AUDIO_BLOB_BYTES);
    const hasAnySpeech =
      this.heldSegments.some((seg) => seg.hasSpeech && seg.blob.size >= MIN_AUDIO_BLOB_BYTES) ||
      (analyserBlockedOrSilent && hasValidBlob);
    if (!hasAnySpeech || this.heldSegments.length === 0) {
      this.discardHeldAudio();
      this.isStopping = false;
      this.setState("IDLE");
      return { text: "", detectedLanguage: this.languageMode, provider: "none" };
    }

    this.setState("TRANSCRIBING");
    const result = await this.transcribeHeldSegments(boundEpoch, {
      tStop,
      tailMs: Math.round(tTailDone - tStop),
      recorderStopMs: Math.round(tRecorderStopped - tTailDone),
    });
    this.isStopping = false;
    return result;
  }

  /**
   * Retries transcription of held audio in memory without requiring the user to speak again.
   */
  public async retry(): Promise<VoiceTranscriptionMeta | null> {
    if (this.heldSegments.length === 0 || this.state === "TRANSCRIBING" || this.state === "LISTENING") {
      return null;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.emitError("offline");
      return null;
    }
    this.epoch += 1;
    const boundEpoch = this.epoch;
    this.lastErrorKind = null;
    this.lastErrorMessage = null;
    this.setState("TRANSCRIBING");
    return this.transcribeHeldSegments(boundEpoch);
  }

  /**
   * Cancels recording or transcription immediately and discards audio.
   */
  public abort(): void {
    this.epoch += 1;
    this.isStarting = false;
    this.isStopping = false;
    this.detachInterruptionListeners();
    this.releaseHardwareResources();
    this.cancelInFlightRequests();
    this.discardHeldAudio();
    this.setState("IDLE");
  }

  public destroy(): void {
    this.abort();
    this.callbacks = {};
  }

  private setupAnalyser(stream: MediaStream, boundEpoch: number) {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        this.analyserWasSuspended = true;
        void ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.25;
      source.connect(analyser);

      this.audioContext = ctx;
      this.sourceNode = source;
      this.analyserNode = analyser;
      this.vadBuffer = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      this.callbacks.onAnalyserChange?.(analyser);

      this.monitorTimer = setInterval(() => {
        this.onMonitorTick(boundEpoch);
      }, VAD_POLL_MS);
    } catch {
      // Fallback if Web Audio API is unavailable: still record & split on duration
      this.monitorTimer = setInterval(() => {
        this.onFallbackMonitorTick(boundEpoch);
      }, 250);
    }
  }

  private onFallbackMonitorTick(boundEpoch: number) {
    if (this.epoch !== boundEpoch || this.state !== "LISTENING") return;
    this.segmentHasSpeech = true;
    this.segmentSpeechFrames += 1;
    const now = Date.now();
    if (now - this.sessionStartMs >= MAX_RECORDING_MS) {
      void this.stop();
      return;
    }
    if (now - this.segmentStartMs >= CHUNK_HARD_MAX_MS || this.activeBytes >= LONG_SEGMENT_SOFT_BYTES) {
      this.rotateSegmentRecorder(boundEpoch);
    }
  }

  private onMonitorTick(boundEpoch: number) {
    if (this.epoch !== boundEpoch || this.state !== "LISTENING") return;
    if (!this.analyserNode || !this.vadBuffer) return;

    if (this.audioContext && this.audioContext.state === "suspended") {
      this.analyserWasSuspended = true;
      void this.audioContext.resume().catch(() => {});
    }

    this.analyserNode.getByteTimeDomainData(this.vadBuffer);
    let sumSq = 0;
    const len = this.vadBuffer.length;
    for (let i = 0; i < len; i++) {
      if (this.vadBuffer[i] !== 128) {
        this.heardAnyNonZeroSample = true;
      }
      const sample = (this.vadBuffer[i] - 128) / 128;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / len);

    const now = Date.now();
    if (rms >= SPEECH_RMS_THRESHOLD) {
      this.segmentSpeechFrames += 1;
      this.segmentLastSpeechMs = now;
      if (this.segmentSpeechFrames >= MIN_SPEECH_FRAMES) {
        this.segmentHasSpeech = true;
      }
    }

    if (now - this.sessionStartMs >= MAX_RECORDING_MS) {
      void this.stop();
      return;
    }

    if (this.isRotatingSegment || !this.recorder || this.recorder.state !== "recording") {
      return;
    }

    const segElapsed = now - this.segmentStartMs;
    const silenceMs = this.segmentLastSpeechMs > 0 ? now - this.segmentLastSpeechMs : segElapsed;

    // Split chunks at natural pauses during recording so earlier chunks transcribe before Stop
    if (this.activeBytes >= LONG_SEGMENT_SOFT_BYTES || segElapsed >= CHUNK_HARD_MAX_MS) {
      this.rotateSegmentRecorder(boundEpoch);
    } else if (segElapsed >= CHUNK_SOFT_MAX_MS && this.segmentHasSpeech && silenceMs >= CHUNK_MICRO_PAUSE_MS) {
      this.rotateSegmentRecorder(boundEpoch);
    } else if (segElapsed >= CHUNK_MIN_SPEECH_MS && this.segmentHasSpeech && silenceMs >= CHUNK_PAUSE_SPLIT_MS) {
      this.rotateSegmentRecorder(boundEpoch);
    }
  }

  private startSegmentRecorder(boundEpoch: number): boolean {
    if (this.epoch !== boundEpoch || !this.mediaStream) return false;

    const options: MediaRecorderOptions = {};
    if (this.selectedMime.mimeType) {
      options.mimeType = this.selectedMime.mimeType;
    }
    options.audioBitsPerSecond = AUDIO_BITRATE_BPS;

    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(this.mediaStream, options);
    } catch {
      try {
        rec = new MediaRecorder(this.mediaStream);
      } catch {
        return false;
      }
    }

    const localChunks: Blob[] = [];
    this.activeChunks = localChunks;
    this.activeBytes = 0;
    this.recorder = rec;
    this.segmentStartMs = Date.now();
    this.segmentLastSpeechMs = 0;
    this.segmentSpeechFrames = 0;
    this.segmentHasSpeech = false;

    rec.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        localChunks.push(ev.data);
        this.activeBytes += ev.data.size;
      }
    };

    try {
      // 100ms timeslice ensures chunks flush promptly on pause split & stop
      rec.start(100);
      return rec.state === "recording";
    } catch {
      return false;
    }
  }

  private rotateSegmentRecorder(boundEpoch: number) {
    if (this.isRotatingSegment) return;
    const oldRec = this.recorder;
    if (!oldRec || oldRec.state === "inactive") return;

    this.isRotatingSegment = true;
    const capturedChunks = this.activeChunks;
    const capturedHasSpeech =
      this.segmentHasSpeech || this.analyserWasSuspended || !this.heardAnyNonZeroSample;
    const capturedStartMs = this.segmentStartMs;
    const mimeInfo = extFromActualMime(
      oldRec.mimeType || this.selectedMime.mimeType,
      this.selectedMime.ext
    );
    const seq = this.nextSeq++;

    this.recorder = null;

    oldRec.onstop = () => {
      if (this.epoch !== boundEpoch) return;
      const blob = new Blob(capturedChunks, { type: mimeInfo.mimeType });
      if (blob.size >= MIN_AUDIO_BLOB_BYTES && capturedHasSpeech) {
        const seg: HeldAudioSegment = {
          seq,
          blob,
          mimeType: mimeInfo.mimeType,
          ext: mimeInfo.ext,
          durationSec: Math.max(0.5, (Date.now() - capturedStartMs) / 1000),
          hasSpeech: capturedHasSpeech,
        };
        this.heldSegments.push(seg);
        // Immediately upload and transcribe completed pause chunk while user keeps speaking
        const bgPromise = this.uploadSegment(seg, boundEpoch, true).then(() => {});
        this.backgroundChunkPromises.set(seq, bgPromise);
      }
    };

    try {
      oldRec.stop();
    } catch {
      /* ignore */
    }

    if (this.epoch === boundEpoch && this.state === "LISTENING" && this.mediaStream) {
      this.startSegmentRecorder(boundEpoch);
    }
    this.isRotatingSegment = false;
  }

  private stopAndCaptureActiveRecorder(boundEpoch: number): Promise<void> {
    return new Promise((resolve) => {
      const rec = this.recorder;
      this.recorder = null;

      if (!rec || rec.state === "inactive") {
        resolve();
        return;
      }

      const capturedChunks = this.activeChunks;
      const capturedHasSpeech =
      this.segmentHasSpeech || this.analyserWasSuspended || !this.heardAnyNonZeroSample;
      const capturedStartMs = this.segmentStartMs;
      const mimeInfo = extFromActualMime(
        rec.mimeType || this.selectedMime.mimeType,
        this.selectedMime.ext
      );
      const seq = this.nextSeq++;

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };

      const safetyTimer = setTimeout(done, 1800);

      rec.onstop = () => {
        clearTimeout(safetyTimer);
        if (this.epoch === boundEpoch) {
          const blob = new Blob(capturedChunks, { type: mimeInfo.mimeType });
          if (blob.size >= MIN_AUDIO_BLOB_BYTES) {
            this.heldSegments.push({
              seq,
              blob,
              mimeType: mimeInfo.mimeType,
              ext: mimeInfo.ext,
              durationSec: Math.max(0.5, (Date.now() - capturedStartMs) / 1000),
              hasSpeech: capturedHasSpeech,
            });
          }
        }
        done();
      };

      try {
        rec.stop();
      } catch {
        clearTimeout(safetyTimer);
        done();
      }
    });
  }

  private async uploadSegment(
    seg: HeldAudioSegment,
    boundEpoch: number,
    isBackground: boolean
  ): Promise<{
    ok: boolean;
    errorKind?: VoiceErrorKind;
    errorMsg?: string;
    uploadStartAt: number;
    uploadEndAt: number;
    apiResponseAt: number;
  }> {
    const uploadStartAt = performance.now();
    const endpoint = resolveApiUrl("/api/transcribe");
    if (isNativePlatform() && !/^https?:\/\//i.test(endpoint)) {
      return {
        ok: false,
        errorKind: "server",
        uploadStartAt,
        uploadEndAt: uploadStartAt,
        apiResponseAt: uploadStartAt,
      };
    }

    if (seg.blob.size > MAX_UPLOAD_BYTES) {
      return {
        ok: false,
        errorKind: "too_large",
        uploadStartAt,
        uploadEndAt: uploadStartAt,
        apiResponseAt: uploadStartAt,
      };
    }

    const token = this.cachedAuthToken || (await getAccessToken());
    const guestId = this.cachedGuestId || getGuestId();
    const controller = new AbortController();
    this.activeAbortControllers.add(controller);
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const formData = new FormData();
      formData.append("file", seg.blob, `recording_${seg.seq}.${seg.ext}`);
      formData.append("mode", this.languageMode);
      formData.append("durationSec", seg.durationSec.toFixed(1));
      formData.append("hasSpeech", seg.hasSpeech ? "1" : "0");

      const prevText = this.completedSegmentTexts.get(seg.seq - 1);
      if (prevText) {
        formData.append("prompt", prevText.slice(-160));
      }

      const headers: Record<string, string> = {
        "x-guest-id": guestId,
        "x-app-lang": this.uiLang || "en",
      };
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      const uploadEndAt = performance.now();
      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: formData,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      this.activeAbortControllers.delete(controller);

      const apiResponseAt = performance.now();
      if (this.epoch !== boundEpoch) {
        return { ok: false, uploadStartAt, uploadEndAt, apiResponseAt };
      }

      const payload = (await res.json().catch(() => ({}))) as {
        text?: string;
        detectedLanguage?: string;
        provider?: string;
        error?: string;
        dailyLimitReached?: boolean;
      };

      if (!res.ok) {
        const errorKind: VoiceErrorKind =
          res.status === 413
            ? "too_large"
            : res.status === 429 && payload.dailyLimitReached
            ? "daily_limit"
            : res.status === 429
            ? "rate_limit"
            : res.status === 504
            ? "timeout"
            : "server";
        return { ok: false, errorKind, errorMsg: payload.error, uploadStartAt, uploadEndAt, apiResponseAt };
      }

      const segText = typeof payload.text === "string" ? payload.text.normalize("NFC").trim() : "";
      this.completedSegmentTexts.set(seg.seq, segText);
      this.chunkMetaBySeq.set(seg.seq, {
        provider: payload.provider || "gemini",
        detectedLanguage: payload.detectedLanguage || this.languageMode,
      });

      if (typeof console !== "undefined" && isBackground) {
        console.info(
          "[VoiceTimingChunk]",
          JSON.stringify({
            seq: seg.seq,
            bytes: seg.blob.size,
            durationSec: Number(seg.durationSec.toFixed(1)),
            apiMs: Math.round(apiResponseAt - uploadStartAt),
            provider: payload.provider,
          })
        );
      }

      return { ok: true, uploadStartAt, uploadEndAt, apiResponseAt };
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      this.activeAbortControllers.delete(controller);
      const now = performance.now();
      const errorKind: VoiceErrorKind =
        typeof navigator !== "undefined" && navigator.onLine === false
          ? "offline"
          : err instanceof Error && err.name === "AbortError"
          ? "timeout"
          : "server";
      return { ok: false, errorKind, uploadStartAt, uploadEndAt: now, apiResponseAt: now };
    }
  }

  private async transcribeHeldSegments(
    boundEpoch: number,
    stopStages?: { tStop: number; tailMs: number; recorderStopMs: number }
  ): Promise<VoiceTranscriptionMeta | null> {
    const endpoint = resolveApiUrl("/api/transcribe");
    if (isNativePlatform() && !/^https?:\/\//i.test(endpoint)) {
      this.emitError("server");
      return null;
    }

    const orderedSegments = [...this.heldSegments].sort((a, b) => a.seq - b.seq);
    const preStartedCount = this.backgroundChunkPromises.size;

    // 1. Kick off uploads for any pending segments not already uploaded in background
    let lastUploadTiming: {
      uploadStartAt: number;
      uploadEndAt: number;
      apiResponseAt: number;
    } | null = null;
    let firstFailure: { kind: VoiceErrorKind; msg?: string } | null = null;

    const tasks: Promise<void>[] = [];
    for (const seg of orderedSegments) {
      if (this.epoch !== boundEpoch) return null;
      if (this.completedSegmentTexts.has(seg.seq)) continue;

      const existingBg = this.backgroundChunkPromises.get(seg.seq);
      if (existingBg) {
        tasks.push(existingBg);
        continue;
      }

      // Skip trailing pure-silence tail if prior segments already captured speech
      if (!seg.hasSpeech && orderedSegments.some((other) => other.seq !== seg.seq && other.hasSpeech)) {
        this.completedSegmentTexts.set(seg.seq, "");
        continue;
      }

      tasks.push(
        this.uploadSegment(seg, boundEpoch, false).then((res) => {
          lastUploadTiming = {
            uploadStartAt: res.uploadStartAt,
            uploadEndAt: res.uploadEndAt,
            apiResponseAt: res.apiResponseAt,
          };
          if (!res.ok && !firstFailure && res.errorKind) {
            firstFailure = { kind: res.errorKind, msg: res.errorMsg };
          }
        })
      );
    }

    await Promise.all(tasks);
    if (this.epoch !== boundEpoch) return null;

    // Re-check any background chunk that finished without text in completedSegmentTexts
    for (const seg of orderedSegments) {
      if (!this.completedSegmentTexts.has(seg.seq)) {
        const res = await this.uploadSegment(seg, boundEpoch, false);
        lastUploadTiming = {
          uploadStartAt: res.uploadStartAt,
          uploadEndAt: res.uploadEndAt,
          apiResponseAt: res.apiResponseAt,
        };
        if (!res.ok) {
          this.emitError(res.errorKind || "server", res.errorMsg);
          return null;
        }
      }
    }

    if (firstFailure) {
      const fail = firstFailure as { kind: VoiceErrorKind; msg?: string };
      this.emitError(fail.kind, fail.msg);
      return null;
    }

    const tPostStart = performance.now();
    const combinedText = orderedSegments
      .map((s) => this.completedSegmentTexts.get(s.seq) || "")
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
      .normalize("NFC");

    const lastMeta = this.chunkMetaBySeq.get(orderedSegments[orderedSegments.length - 1]?.seq ?? -1);
    const result: VoiceTranscriptionMeta = {
      text: combinedText,
      detectedLanguage: lastMeta?.detectedLanguage || this.languageMode,
      provider: lastMeta?.provider || "gemini",
    };

    // Clear held audio immediately once transcription succeeds for insertion
    this.discardHeldAudio();
    this.setState("IDLE");
    this.callbacks.onTranscriptReady?.(result);
    const tTextShown = performance.now();

    if (typeof console !== "undefined") {
      const timingPayload = {
        chunksTotal: orderedSegments.length,
        chunksPreTranscribed: preStartedCount,
        provider: result.provider,
        detectedLanguage: result.detectedLanguage,
        tailMs: stopStages?.tailMs ?? 0,
        recorderStopMs: stopStages?.recorderStopMs ?? 0,
        uploadStartOffsetMs:
          stopStages && lastUploadTiming
            ? Math.round(lastUploadTiming.uploadStartAt - stopStages.tStop)
            : 0,
        uploadPrepMs: lastUploadTiming
          ? Math.round(lastUploadTiming.uploadEndAt - lastUploadTiming.uploadStartAt)
          : 0,
        speechApiResponseMs: lastUploadTiming
          ? Math.round(lastUploadTiming.apiResponseAt - lastUploadTiming.uploadEndAt)
          : 0,
        postProcessingMs: Math.round(tTextShown - tPostStart),
        totalAfterStopMs: stopStages ? Math.round(tTextShown - stopStages.tStop) : 0,
      };
      console.info("[VoiceTiming]", JSON.stringify(timingPayload));
    }

    return result;
  }

  private attachInterruptionListeners(stream: MediaStream, boundEpoch: number) {
    this.detachInterruptionListeners();

    const handleInterruption = () => {
      if (this.epoch !== boundEpoch || this.state !== "LISTENING" || this.isStopping) return;
      // Gracefully stop & capture audio so phone calls or backgrounding never discard recorded speech
      void this.stop();
    };

    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        handleInterruption();
      }
    };

    const tracks = stream.getAudioTracks();
    for (const track of tracks) {
      track.addEventListener("ended", handleInterruption);
    }

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", handleInterruption);
    }

    this.lifecycleCleanup = () => {
      for (const track of tracks) {
        track.removeEventListener("ended", handleInterruption);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", handleInterruption);
      }
    };
  }

  private detachInterruptionListeners() {
    if (this.lifecycleCleanup) {
      this.lifecycleCleanup();
      this.lifecycleCleanup = null;
    }
  }

  private releaseHardwareResources() {
    if (this.monitorTimer) {
      clearInterval(this.monitorTimer);
      this.monitorTimer = null;
    }

    if (this.recorder && this.recorder.state !== "inactive") {
      try {
        this.recorder.onstop = null;
        this.recorder.ondataavailable = null;
        this.recorder.stop();
      } catch {}
    }
    this.recorder = null;

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {}
      this.sourceNode = null;
    }
    if (this.analyserNode) {
      try {
        this.analyserNode.disconnect();
      } catch {}
      this.analyserNode = null;
    }
    this.callbacks.onAnalyserChange?.(null);

    if (this.audioContext) {
      try {
        if (this.audioContext.state !== "closed") {
          void this.audioContext.close().catch(() => {});
        }
      } catch {}
      this.audioContext = null;
    }
    this.vadBuffer = null;

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      this.mediaStream = null;
      this.callbacks.onMediaStreamChange?.(null);
    }
  }

  private cancelInFlightRequests() {
    for (const ctrl of this.activeAbortControllers) {
      try {
        ctrl.abort();
      } catch {}
    }
    this.activeAbortControllers.clear();
  }
}
