/**
 * voiceSessionManager.ts — Focentia Shared Groq Whisper Speech-to-Text Engine
 *
 * Replaces Web Speech API & native SpeechRecognition with MediaRecorder + Web Audio VAD +
 * Groq Whisper (`whisper-large-v3`) via POST /api/transcribe.
 *
 * Guarantees:
 * 1. Continuous recording without beeps or gaps: rotates MediaRecorder cleanly on the same
 *    open MediaStream so every uploaded segment is a complete, decodable audio container.
 * 2. Smart Voice Activity Detection (VAD):
 *    - Never sends silent segments (prevents Whisper hallucinations on silence).
 *    - Avoids segments under 10s where possible using a longer early pause threshold (2.8s),
 *      switches to ~1s natural pause after 10s, and cleanly splits around 25s (preferring
 *      a brief inter-word pause between 22s and 25.5s).
 *    - Always flushes the final segment immediately on Stop / Pause and releases the mic.
 * 3. Strict spoken ordering: concurrent segment uploads are committed in exact sequence order
 *    with continuity prompt chaining from prior transcript text.
 * 4. Resilient error handling: 429 retry-after with bounded retries, timeout/offline/permission
 *    handling in Bangla/English, never losing already transcribed text.
 * 5. Real-time amplitude broadcast to VoiceWaveform & VoiceReactiveGlow without competing streams.
 */

import { resolveApiUrl } from "@/lib/backendUrl";
import {
  reconcileOverlappingChunks,
  mergeTranscripts,
} from "./transcriptReconciler";
import {
  resolveGroqWhisperLang,
  type SupportedSpeechLang,
} from "./voiceLang";
import { broadcastSpeechActivity } from "../../hooks/useVoiceAmplitude";

export type { SupportedSpeechLang };
export type VoiceState = "IDLE" | "RECORDING" | "STOPPING" | "FINALIZING" | "PAUSED" | "ERROR";

export interface VoiceSessionCallbacks {
  /** Called as each transcribed segment completes in strict spoken order */
  onSegmentCommit?: (fullCommittedText: string, newChunk: string) => void;
  /** Called ONCE when a recording session finishes on Stop / Pause */
  onFinalCommit?: (fullCommittedText: string, sessionDeltaChunk: string) => void;
  /** Interim / processing status text while waiting on Whisper */
  onInterimChange?: (interimText: string) => void;
  /** Internal session final accumulation */
  onSessionFinalChange?: (sessionFinalText: string) => void;
  /** Whether one or more audio segments are currently transcribing */
  onProcessingChange?: (isProcessing: boolean) => void;
  /** Active MediaStream updates (for VoiceAssistantModal / useAudioAnalyzer reuse) */
  onMediaStreamChange?: (stream: MediaStream | null) => void;
  /** State machine transitions */
  onStateChange?: (state: VoiceState) => void;
  /** User-actionable error messages */
  onError?: (errorMessage: string) => void;
}

// ── VAD & Segmentation Constants ──
const VAD_TICK_MS = 40;
const SPEECH_RMS_THRESHOLD = 0.005;
const MIN_SPEECH_FRAMES = 3; // ~120ms of speech to capture quiet voices while filtering clicks
const MIN_AUDIO_BLOB_BYTES = 1200;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB safety guard

const EARLY_PAUSE_MS = 2800; // Under 10s: longer pause threshold to avoid tiny segments
const EARLY_MIN_SEGMENT_MS = 3500;
const TARGET_MIN_SEGMENT_MS = 10000; // After 10s: send after ~1s natural pause
const NATURAL_PAUSE_MS = 1000;
const SOFT_SPLIT_WINDOW_MS = 22000; // Look for a brief micro-pause between 22s and 25.5s
const MICRO_PAUSE_MS = 320;
const HARD_SPLIT_MS = 25500; // Force split around 25s
const PURE_SILENCE_ROTATE_MS = 15000; // Discard silent buffer periodically so memory stays small

const FETCH_TIMEOUT_MS = 25000;
const MAX_429_RETRIES = 2;
const MAX_TRANSIENT_RETRIES = 1;
const AUDIO_BITRATE_BPS = 48000; // ~150 KB per 25s Opus clip for crisp Bangla consonants

const HALLUCINATION_PATTERNS = [
  /^thank you\.?$/i,
  /^thanks for watching\.?$/i,
  /^please subscribe\.?$/i,
  /^subscribe\.?$/i,
  /^you$/i,
  /^\.+$/,
  /^ধন্যবাদ\.?$/,
  /^সবাইকে ধন্যবাদ\.?$/,
  /^ভিডিওটি দেখার জন্য ধন্যবাদ\.?$/,
  /^সাবস্ক্রাইব করুন\.?$/,
  /^সাবস্ক্রাইব\.?$/,
];

const MIME_CANDIDATES: Array<{ mimeType: string; ext: string }> = [
  { mimeType: "audio/webm;codecs=opus", ext: "webm" },
  { mimeType: "audio/webm", ext: "webm" },
  { mimeType: "audio/mp4;codecs=mp4a.40.2", ext: "m4a" },
  { mimeType: "audio/mp4", ext: "m4a" },
  { mimeType: "audio/ogg;codecs=opus", ext: "ogg" },
  { mimeType: "audio/ogg", ext: "ogg" },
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isBanglaLang(lang: SupportedSpeechLang): boolean {
  return lang === "bn-BD" || lang === "bn";
}

function getLocalizedError(
  lang: SupportedSpeechLang,
  kind: "offline" | "unsupported" | "permission" | "no_mic" | "mic_busy" | "rate_limit" | "timeout" | "too_large" | "server"
): string {
  const bn = isBanglaLang(lang);
  switch (kind) {
    case "offline":
      return bn
        ? "আপনি বর্তমানে অফলাইনে আছেন। ভয়েস ইনপুটের জন্য ইন্টারনেট প্রয়োজন।"
        : "You are currently offline. Voice input needs internet.";
    case "unsupported":
      return bn
        ? "এই ব্রাউজারে মাইক্রোফোন রেকর্ডিং সাপোর্ট করে না।"
        : "Microphone recording is not supported in this browser.";
    case "permission":
      return bn
        ? "মাইক্রোফোনের অনুমতি দেওয়া হয়নি। অনুগ্রহ করে সেটিংসে মাইক্রোফোন অ্যালাউ করুন।"
        : "Microphone permission denied. Please allow microphone access in settings.";
    case "no_mic":
      return bn
        ? "কোনো মাইক্রোফোন পাওয়া যায়নি। অনুগ্রহ করে মাইক্রোফোন সংযুক্ত করুন।"
        : "No microphone found. Please connect a microphone.";
    case "mic_busy":
      return bn
        ? "মাইক্রোফোনটি অন্য অ্যাপে ব্যবহৃত হচ্ছে। অনুগ্রহ করে আবার চেষ্টা করুন।"
        : "Microphone is currently in use by another app. Please try again.";
    case "rate_limit":
      return bn
        ? "অনেক বেশি অনুরোধ হয়েছে, একটু পর আবার চেষ্টা করুন।"
        : "Too many requests. Please wait a moment and try again.";
    case "timeout":
      return bn
        ? "ভয়েস প্রসেস করতে সময় বেশি লাগছে। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।"
        : "Transcription timed out. Please check your connection and try again.";
    case "too_large":
      return bn
        ? "অডিও অংশটি খুব বড় হয়ে গেছে। অনুগ্রহ করে আবার চেষ্টা করুন।"
        : "Audio segment was too large to upload. Please try again.";
    case "server":
    default:
      return bn
        ? "ভয়েস টেক্সটে রূপান্তর করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।"
        : "Could not transcribe audio. Please try again.";
  }
}

interface PendingSegmentResult {
  text: string;
}

export class VoiceSessionManager {
  private state: VoiceState = "IDLE";
  private language: SupportedSpeechLang = "en-US";

  private epoch = 0;
  private isStarting = false;
  private hasCommitted = false;

  private committedBaseText = "";
  private sessionFinalTranscript = "";
  private sessionInterimTranscript = "";
  private latestPromptTail = "";

  // Media & Web Audio VAD
  private mediaStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private vadBuffer: Uint8Array<ArrayBuffer> | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;

  // Active MediaRecorder segment
  private recorder: MediaRecorder | null = null;
  private activeChunks: Blob[] = [];
  private selectedMime: { mimeType: string; ext: string } = { mimeType: "", ext: "webm" };
  private segmentStartMs = 0;
  private segmentLastSpeechMs = 0;
  private segmentSpeechFrames = 0;
  private segmentHasSpeech = false;
  private isRotatingRecorder = false;

  // Ordered segment transcription queue
  private nextEnqueueSeq = 0;
  private nextCommitSeq = 0;
  private pendingUploads = 0;
  private segmentResults = new Map<number, PendingSegmentResult>();
  private inFlightPromises = new Set<Promise<void>>();
  private activeAbortControllers = new Set<AbortController>();
  private finishResolvers: Array<(finalText: string) => void> = [];
  private pendingStopIsPause = false;

  private callbacks: VoiceSessionCallbacks = {};

  constructor(callbacks?: VoiceSessionCallbacks) {
    if (callbacks) {
      this.callbacks = callbacks;
    }
  }

  public setCallbacks(callbacks: VoiceSessionCallbacks) {
    this.callbacks = callbacks;
  }

  public getState(): VoiceState {
    return this.state;
  }

  public getLanguage(): SupportedSpeechLang {
    return this.language;
  }

  public getCommittedBaseText(): string {
    return this.committedBaseText;
  }

  public getSessionFinalTranscript(): string {
    return this.sessionFinalTranscript;
  }

  public getSessionInterimTranscript(): string {
    return this.sessionInterimTranscript;
  }

  public getMediaStream(): MediaStream | null {
    return this.mediaStream;
  }

  public isProcessing(): boolean {
    return this.pendingUploads > 0;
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

  private updateProcessingIndicator() {
    const busy = this.pendingUploads > 0;
    this.callbacks.onProcessingChange?.(busy);
    if (busy) {
      const hint = isBanglaLang(this.language) ? "ভয়েস প্রসেস হচ্ছে..." : "Transcribing...";
      this.sessionInterimTranscript = hint;
      this.callbacks.onInterimChange?.(hint);
    } else if (this.sessionInterimTranscript) {
      this.sessionInterimTranscript = "";
      this.callbacks.onInterimChange?.("");
    }
  }

  /**
   * Starts a new continuous Groq Whisper dictation session.
   */
  public async start(options?: {
    language?: SupportedSpeechLang;
    baseText?: string;
  }): Promise<void> {
    if (
      this.isStarting ||
      this.state === "RECORDING" ||
      this.state === "FINALIZING" ||
      this.state === "STOPPING"
    ) {
      return;
    }

    if (options?.language) {
      this.language = options.language;
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const msg = getLocalizedError(this.language, "offline");
      this.setState("ERROR");
      this.callbacks.onError?.(msg);
      return;
    }

    if (!this.isBrowserSupported()) {
      const msg = getLocalizedError(this.language, "unsupported");
      this.setState("ERROR");
      this.callbacks.onError?.(msg);
      return;
    }

    this.releaseHardwareResources();
    this.cancelInFlightRequests();

    this.epoch += 1;
    const boundEpoch = this.epoch;
    this.isStarting = true;
    this.hasCommitted = false;
    this.pendingStopIsPause = false;
    this.finishResolvers = [];

    this.committedBaseText =
      options?.baseText !== undefined ? options.baseText : this.committedBaseText;
    this.sessionFinalTranscript = "";
    this.sessionInterimTranscript = "";
    this.latestPromptTail = this.committedBaseText.trim().slice(-220);

    this.nextEnqueueSeq = 0;
    this.nextCommitSeq = 0;
    this.pendingUploads = 0;
    this.segmentResults.clear();
    this.inFlightPromises.clear();
    this.isRotatingRecorder = false;

    this.setState("RECORDING");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: true,
          channelCount: 1,
          sampleRate: { ideal: 16000 },
        },
      });

      // Guard if user aborted/stopped while permission dialog was open
      if (this.epoch !== boundEpoch || this.getState() !== "RECORDING") {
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

      this.setupVadAnalyzer(stream, boundEpoch);
      this.startSegmentRecorder(boundEpoch);
      this.isStarting = false;
    } catch (err: unknown) {
      this.isStarting = false;
      if (this.epoch !== boundEpoch) return;

      this.releaseHardwareResources();
      this.setState("ERROR");

      const errName = err instanceof Error ? err.name : "";
      if (errName === "NotAllowedError" || errName === "PermissionDeniedError" || errName === "SecurityError") {
        this.callbacks.onError?.(getLocalizedError(this.language, "permission"));
      } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
        this.callbacks.onError?.(getLocalizedError(this.language, "no_mic"));
      } else if (errName === "NotReadableError" || errName === "TrackStartError") {
        this.callbacks.onError?.(getLocalizedError(this.language, "mic_busy"));
      } else {
        this.callbacks.onError?.(getLocalizedError(this.language, "permission"));
      }
    }
  }

  /**
   * Pause recording: flushes final audio segment, releases mic, transitions to PAUSED.
   */
  public async pause(): Promise<string> {
    if (this.state !== "RECORDING") {
      return this.getFullCurrentText();
    }
    return this.finishSession(true);
  }

  /**
   * Resume recording from PAUSED or IDLE state.
   */
  public async resume(baseText?: string): Promise<void> {
    if (this.state !== "PAUSED" && this.state !== "IDLE") return;
    await this.start({
      baseText: baseText !== undefined ? baseText : this.committedBaseText,
    });
  }

  /**
   * Stop recording: flushes final audio segment, releases mic, transitions to IDLE.
   */
  public async stop(): Promise<string> {
    if (
      this.state !== "RECORDING" &&
      this.state !== "FINALIZING" &&
      this.state !== "STOPPING"
    ) {
      return this.getFullCurrentText();
    }
    return this.finishSession(false);
  }

  /**
   * Abort recording immediately: releases mic, cancels pending uploads, does not overwrite committed text.
   */
  public abort(): void {
    this.epoch += 1;
    this.isStarting = false;
    this.hasCommitted = true;
    this.releaseHardwareResources();
    this.cancelInFlightRequests();
    this.segmentResults.clear();
    this.inFlightPromises.clear();
    this.pendingUploads = 0;
    this.sessionFinalTranscript = "";
    this.sessionInterimTranscript = "";
    this.callbacks.onProcessingChange?.(false);
    this.callbacks.onInterimChange?.("");
    broadcastSpeechActivity(false, 0);
    this.setState("IDLE");
  }

  /**
   * Syncs external manual typing into the committed base text memory.
   */
  public setManualBaseText(text: string): void {
    this.committedBaseText = text || "";
    this.latestPromptTail = this.committedBaseText.trim().slice(-220);
  }

  /**
   * Updates language setting. If actively recording, flushes current segment in previous language
   * and continues recording seamlessly in the new language.
   */
  public setLanguage(newLang: SupportedSpeechLang): void {
    if (this.language === newLang) return;
    const prevLang = this.language;
    this.language = newLang;

    if (this.state === "RECORDING" && !this.isRotatingRecorder) {
      // Flush current segment under previous language without releasing the mic
      this.rotateSegmentRecorder(this.epoch, prevLang, true);
    }
  }

  public destroy() {
    this.abort();
    this.callbacks = {};
  }

  private getFullCurrentText(): string {
    return mergeTranscripts(this.committedBaseText, this.sessionFinalTranscript);
  }

  private setupVadAnalyzer(stream: MediaStream, boundEpoch: number) {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.45;
      source.connect(analyser);

      this.audioContext = ctx;
      this.sourceNode = source;
      this.analyserNode = analyser;
      this.vadBuffer = new Uint8Array(new ArrayBuffer(analyser.fftSize));

      this.vadTimer = setInterval(() => {
        this.onVadTick(boundEpoch);
      }, VAD_TICK_MS);
    } catch {
      // If Web Audio API fails on a restricted device, recording still works via hard 25s timer
      this.vadTimer = setInterval(() => {
        this.onVadFallbackTick(boundEpoch);
      }, 250);
    }
  }

  private onVadFallbackTick(boundEpoch: number) {
    if (this.epoch !== boundEpoch || this.state !== "RECORDING" || this.isRotatingRecorder) {
      return;
    }
    this.segmentHasSpeech = true;
    this.segmentSpeechFrames = Math.max(this.segmentSpeechFrames, MIN_SPEECH_FRAMES + 1);
    const elapsed = Date.now() - this.segmentStartMs;
    if (elapsed >= HARD_SPLIT_MS) {
      this.rotateSegmentRecorder(boundEpoch, this.language, false);
    }
  }

  private onVadTick(boundEpoch: number) {
    if (this.epoch !== boundEpoch || this.state !== "RECORDING") {
      return;
    }
    if (!this.analyserNode || !this.vadBuffer) return;

    this.analyserNode.getByteTimeDomainData(this.vadBuffer);

    let sumSq = 0;
    const len = this.vadBuffer.length;
    for (let i = 0; i < len; i++) {
      const sample = (this.vadBuffer[i] - 128) / 128;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / len);
    const isSpeakingNow = rms >= SPEECH_RMS_THRESHOLD;
    const visualAmp = Math.min(1, rms * 5.4);

    broadcastSpeechActivity(isSpeakingNow, visualAmp);

    const now = Date.now();
    if (isSpeakingNow) {
      this.segmentSpeechFrames += 1;
      this.segmentLastSpeechMs = now;
      if (this.segmentSpeechFrames >= MIN_SPEECH_FRAMES) {
        this.segmentHasSpeech = true;
      }
    }

    if (this.isRotatingRecorder || !this.recorder || this.recorder.state !== "recording") {
      return;
    }

    const elapsed = now - this.segmentStartMs;
    const silenceMs = this.segmentLastSpeechMs > 0 ? now - this.segmentLastSpeechMs : elapsed;

    // 1. Pure long silence: silently reset buffer without uploading
    if (!this.segmentHasSpeech && elapsed >= PURE_SILENCE_ROTATE_MS) {
      this.rotateSegmentRecorder(boundEpoch, this.language, false);
      return;
    }

    // 2. Approaching 25s limit: prefer splitting on a brief micro-pause to avoid cutting words
    if (elapsed >= SOFT_SPLIT_WINDOW_MS) {
      if ((this.segmentHasSpeech && silenceMs >= MICRO_PAUSE_MS) || elapsed >= HARD_SPLIT_MS) {
        this.rotateSegmentRecorder(boundEpoch, this.language, false);
        return;
      }
    }

    // 3. Past 10s: send after ~1 second natural pause
    if (elapsed >= TARGET_MIN_SEGMENT_MS && this.segmentHasSpeech && silenceMs >= NATURAL_PAUSE_MS) {
      this.rotateSegmentRecorder(boundEpoch, this.language, false);
      return;
    }

    // 4. Under 10s: use longer pause threshold (2.8s) so natural mid-sentence pauses keep accumulating
    if (
      elapsed >= EARLY_MIN_SEGMENT_MS &&
      elapsed < TARGET_MIN_SEGMENT_MS &&
      this.segmentHasSpeech &&
      silenceMs >= EARLY_PAUSE_MS
    ) {
      this.rotateSegmentRecorder(boundEpoch, this.language, false);
    }
  }

  private startSegmentRecorder(boundEpoch: number) {
    if (this.epoch !== boundEpoch || !this.mediaStream || this.state !== "RECORDING") {
      return;
    }

    const options: MediaRecorderOptions = {};
    if (this.selectedMime.mimeType) {
      options.mimeType = this.selectedMime.mimeType;
    }
    options.audioBitsPerSecond = AUDIO_BITRATE_BPS;

    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(this.mediaStream, options);
    } catch {
      // Fallback without bitrate / mimeType constraints
      rec = new MediaRecorder(this.mediaStream);
    }

    const localChunks: Blob[] = [];
    this.activeChunks = localChunks;
    this.recorder = rec;
    this.segmentStartMs = Date.now();
    this.segmentLastSpeechMs = 0;
    this.segmentSpeechFrames = 0;
    this.segmentHasSpeech = false;

    rec.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        localChunks.push(ev.data);
      }
    };

    rec.onerror = () => {
      // If recorder fails mid-session, attempt clean restart on same stream if still recording
      if (this.epoch === boundEpoch && this.state === "RECORDING" && this.recorder === rec) {
        this.isRotatingRecorder = false;
        setTimeout(() => {
          if (this.epoch === boundEpoch && this.state === "RECORDING") {
            this.startSegmentRecorder(boundEpoch);
          }
        }, 120);
      }
    };

    try {
      rec.start();
    } catch {
      this.setState("ERROR");
      this.callbacks.onError?.(getLocalizedError(this.language, "unsupported"));
    }
  }

  /**
   * Cleanly stops the current MediaRecorder (producing a complete, decodable audio container)
   * and immediately starts a new MediaRecorder on the same MediaStream for gapless dictation.
   */
  private rotateSegmentRecorder(
    boundEpoch: number,
    segmentLang: SupportedSpeechLang,
    forceKeepIfSpeech: boolean
  ) {
    if (this.isRotatingRecorder) return;
    const oldRec = this.recorder;
    if (!oldRec || oldRec.state === "inactive") return;

    this.isRotatingRecorder = true;

    const capturedChunks = this.activeChunks;
    const capturedHasSpeech = this.segmentHasSpeech;
    const capturedSpeechFrames = this.segmentSpeechFrames;
    const capturedMime = oldRec.mimeType || this.selectedMime.mimeType || "audio/webm";
    const capturedExt = this.selectedMime.ext || "webm";

    // Detach current recorder reference before starting the next one
    this.recorder = null;

    oldRec.onstop = () => {
      if (this.epoch !== boundEpoch) return;
      const shouldSend = capturedHasSpeech && capturedSpeechFrames >= MIN_SPEECH_FRAMES;
      if (!shouldSend && !forceKeepIfSpeech) {
        return;
      }
      if (!capturedHasSpeech) {
        return;
      }
      const blob = new Blob(capturedChunks, { type: capturedMime });
      if (blob.size < MIN_AUDIO_BLOB_BYTES) {
        return;
      }
      this.enqueueSegmentForTranscription(
        blob,
        capturedMime,
        capturedExt,
        capturedSpeechFrames,
        segmentLang,
        boundEpoch
      );
    };

    try {
      oldRec.stop();
    } catch {
      /* ignore */
    }

    // Immediately launch next MediaRecorder on the same open stream
    if (this.epoch === boundEpoch && this.state === "RECORDING" && this.mediaStream) {
      this.startSegmentRecorder(boundEpoch);
    }
    this.isRotatingRecorder = false;
  }

  /**
   * Stops the active recorder on Stop/Pause, resolves once its final blob is enqueued.
   */
  private stopAndFlushActiveRecorder(boundEpoch: number): Promise<void> {
    return new Promise((resolve) => {
      const rec = this.recorder;
      this.recorder = null;

      if (!rec || rec.state === "inactive") {
        resolve();
        return;
      }

      const capturedChunks = this.activeChunks;
      const capturedHasSpeech = this.segmentHasSpeech;
      const capturedSpeechFrames = this.segmentSpeechFrames;
      const capturedMime = rec.mimeType || this.selectedMime.mimeType || "audio/webm";
      const capturedExt = this.selectedMime.ext || "webm";
      const capturedLang = this.language;

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };

      const safetyTimer = setTimeout(done, 1500);

      rec.onstop = () => {
        clearTimeout(safetyTimer);
        if (this.epoch === boundEpoch && capturedHasSpeech && capturedSpeechFrames >= MIN_SPEECH_FRAMES) {
          const blob = new Blob(capturedChunks, { type: capturedMime });
          if (blob.size >= MIN_AUDIO_BLOB_BYTES) {
            this.enqueueSegmentForTranscription(
              blob,
              capturedMime,
              capturedExt,
              capturedSpeechFrames,
              capturedLang,
              boundEpoch
            );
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

  private enqueueSegmentForTranscription(
    blob: Blob,
    mimeType: string,
    ext: string,
    speechFrames: number,
    segmentLang: SupportedSpeechLang,
    boundEpoch: number
  ) {
    if (this.epoch !== boundEpoch) return;

    if (blob.size > MAX_UPLOAD_BYTES) {
      this.callbacks.onError?.(getLocalizedError(segmentLang, "too_large"));
      return;
    }

    const seq = this.nextEnqueueSeq++;
    this.pendingUploads += 1;
    this.updateProcessingIndicator();

    const task = this.transcribeSegmentWithRetries(
      seq,
      blob,
      mimeType,
      ext,
      speechFrames,
      segmentLang,
      boundEpoch
    ).finally(() => {
      this.inFlightPromises.delete(task);
      if (this.epoch === boundEpoch) {
        this.pendingUploads = Math.max(0, this.pendingUploads - 1);
        this.updateProcessingIndicator();
      }
    });

    this.inFlightPromises.add(task);
  }

  private async transcribeSegmentWithRetries(
    seq: number,
    blob: Blob,
    mimeType: string,
    ext: string,
    speechFrames: number,
    segmentLang: SupportedSpeechLang,
    boundEpoch: number
  ): Promise<void> {
    const endpoint = resolveApiUrl("/api/transcribe");
    const whisperLang = resolveGroqWhisperLang(segmentLang);

    let rateLimitRetries = 0;
    let transientRetries = 0;

    while (this.epoch === boundEpoch) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        this.callbacks.onError?.(getLocalizedError(segmentLang, "offline"));
        this.recordSegmentResult(seq, "", boundEpoch);
        return;
      }

      const controller = new AbortController();
      this.activeAbortControllers.add(controller);
      const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

      try {
        const formData = new FormData();
        formData.append("file", blob, `segment_${seq}.${ext}`);
        if (whisperLang) {
          formData.append("language", whisperLang);
        }
        const continuityPrompt = this.latestPromptTail.trim();
        if (continuityPrompt) {
          formData.append("prompt", continuityPrompt);
        }

        const res = await fetch(endpoint, {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
        this.activeAbortControllers.delete(controller);

        if (this.epoch !== boundEpoch) return;

        if (res.status === 429) {
          if (rateLimitRetries < MAX_429_RETRIES) {
            rateLimitRetries += 1;
            const retryAfterRaw = res.headers.get("retry-after");
            const parsedSec = retryAfterRaw ? Number.parseFloat(retryAfterRaw) : 2;
            const waitMs = Math.min(Math.max(Number.isFinite(parsedSec) ? parsedSec * 1000 : 2000, 1000), 15000);
            await sleep(waitMs);
            continue;
          }
          this.callbacks.onError?.(getLocalizedError(segmentLang, "rate_limit"));
          this.recordSegmentResult(seq, "", boundEpoch);
          return;
        }

        if (res.status === 413) {
          this.callbacks.onError?.(getLocalizedError(segmentLang, "too_large"));
          this.recordSegmentResult(seq, "", boundEpoch);
          return;
        }

        if (res.status >= 500 && transientRetries < MAX_TRANSIENT_RETRIES) {
          transientRetries += 1;
          await sleep(1200);
          continue;
        }

        if (!res.ok) {
          this.callbacks.onError?.(getLocalizedError(segmentLang, "server"));
          this.recordSegmentResult(seq, "", boundEpoch);
          return;
        }

        const data = (await res.json().catch(() => ({}))) as { text?: string };
        let text = typeof data?.text === "string" ? data.text.trim() : "";

        // Guard against Whisper silence hallucinations on very weak/brief clips
        if (text && speechFrames < 8 && HALLUCINATION_PATTERNS.some((re) => re.test(text))) {
          text = "";
        }

        this.recordSegmentResult(seq, text, boundEpoch);
        return;
      } catch (err: unknown) {
        clearTimeout(timeoutId);
        this.activeAbortControllers.delete(controller);

        if (this.epoch !== boundEpoch) return;

        const isAbort = err instanceof Error && err.name === "AbortError";
        if (transientRetries < MAX_TRANSIENT_RETRIES && (typeof navigator === "undefined" || navigator.onLine !== false)) {
          transientRetries += 1;
          await sleep(1200);
          continue;
        }

        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          this.callbacks.onError?.(getLocalizedError(segmentLang, "offline"));
        } else if (isAbort) {
          this.callbacks.onError?.(getLocalizedError(segmentLang, "timeout"));
        } else {
          this.callbacks.onError?.(getLocalizedError(segmentLang, "server"));
        }
        this.recordSegmentResult(seq, "", boundEpoch);
        return;
      }
    }
  }

  private recordSegmentResult(seq: number, text: string, boundEpoch: number) {
    if (this.epoch !== boundEpoch) return;
    this.segmentResults.set(seq, { text });
    this.flushOrderedSegments(boundEpoch);
  }

  private flushOrderedSegments(boundEpoch: number) {
    if (this.epoch !== boundEpoch) return;

    while (this.segmentResults.has(this.nextCommitSeq)) {
      const item = this.segmentResults.get(this.nextCommitSeq)!;
      this.segmentResults.delete(this.nextCommitSeq);
      this.nextCommitSeq += 1;

      const chunkText = item.text.trim();
      if (!chunkText) continue;

      const { merged, newChunk } = reconcileOverlappingChunks(
        this.sessionFinalTranscript,
        chunkText
      );
      this.sessionFinalTranscript = merged;

      const fullText = mergeTranscripts(this.committedBaseText, this.sessionFinalTranscript);
      this.latestPromptTail = fullText.slice(-220);

      if (newChunk) {
        this.callbacks.onSessionFinalChange?.(this.sessionFinalTranscript);
        this.callbacks.onSegmentCommit?.(fullText, newChunk);
      }
    }
  }

  private async finishSession(isPause: boolean): Promise<string> {
    if (this.state === "STOPPING" || this.state === "FINALIZING") {
      return new Promise((resolve) => {
        this.finishResolvers.push(resolve);
      });
    }

    const boundEpoch = this.epoch;
    this.pendingStopIsPause = isPause;
    this.setState(isPause ? "FINALIZING" : "STOPPING");
    broadcastSpeechActivity(false, 0);

    // 1. Stop VAD timer immediately
    this.stopVadTimer();

    // 2. Flush final MediaRecorder segment (even if < 10s)
    await this.stopAndFlushActiveRecorder(boundEpoch);

    // 3. Release microphone immediately so OS mic indicator turns off while final upload completes
    this.releaseHardwareResources();

    // 4. Wait for all in-flight transcription requests to finish in order
    if (this.inFlightPromises.size > 0) {
      await Promise.allSettled(Array.from(this.inFlightPromises));
    }

    if (this.epoch !== boundEpoch) {
      const current = this.getFullCurrentText();
      this.resolveFinishWaiters(current);
      return current;
    }

    const finalResult = this.executeFinalCommit(this.pendingStopIsPause);
    this.resolveFinishWaiters(finalResult);
    return finalResult;
  }

  private resolveFinishWaiters(finalText: string) {
    const waiters = this.finishResolvers.splice(0, this.finishResolvers.length);
    for (const resolve of waiters) {
      resolve(finalText);
    }
  }

  private executeFinalCommit(isPause: boolean): string {
    if (this.hasCommitted) {
      return this.committedBaseText;
    }
    this.hasCommitted = true;

    this.flushOrderedSegments(this.epoch);

    const finalSessionText = this.sessionFinalTranscript.trim();
    const mergedFullText = mergeTranscripts(this.committedBaseText, finalSessionText);

    this.committedBaseText = mergedFullText;
    this.latestPromptTail = mergedFullText.slice(-220);
    this.sessionFinalTranscript = "";
    this.sessionInterimTranscript = "";
    this.callbacks.onProcessingChange?.(false);
    this.callbacks.onInterimChange?.("");

    broadcastSpeechActivity(false, 0);
    this.setState(isPause ? "PAUSED" : "IDLE");

    this.callbacks.onFinalCommit?.(mergedFullText, finalSessionText);
    return mergedFullText;
  }

  private stopVadTimer() {
    if (this.vadTimer) {
      clearInterval(this.vadTimer);
      this.vadTimer = null;
    }
  }

  private releaseHardwareResources() {
    this.stopVadTimer();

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
