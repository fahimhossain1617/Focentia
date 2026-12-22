"use client";

import { useState, useRef, useEffect, useCallback, type RefObject } from "react";
import {
  VoiceSessionManager,
  type VoiceErrorKind,
  type VoiceState,
  type VoiceTranscriptionMeta,
} from "@/services/voice/voiceSessionManager";
import {
  getNextVoiceLangMode,
  loadSavedVoiceLangMode,
  normalizeVoiceLangMode,
  type SupportedSpeechLang,
  type VoiceLangMode,
} from "@/services/voice/voiceLang";
import { insertTranscriptAtCursor } from "@/services/voice/cursorInsert";
import { isNativePlatform } from "@/lib/backendUrl";
import { FocentiaNative } from "@/plugins/focentia-native";

export type { VoiceState, VoiceErrorKind, VoiceLangMode, SupportedSpeechLang };

export interface UseVoiceInputOptions {
  /** UI language for localized error/status messages ("en" | "bn") */
  uiLang?: string;
  /** Optional ref to target textarea for cursor-safe insertion & native Undo */
  editorRef?: RefObject<HTMLTextAreaElement | null>;
  /** Current text value when using controlled textarea */
  currentValue?: string;
  /** Controlled text setter called after cursor-safe insertion */
  onValueChange?: (nextValue: string) => void;
  /** Raw transcript callback (fires once recording is transcribed) */
  onTranscript?: (result: VoiceTranscriptionMeta) => void;
  /** Optional user-facing error handler */
  onError?: (errorMessage: string, kind: VoiceErrorKind) => void;
  /** State transition callback */
  onStateChange?: (state: VoiceState) => void;
}

/**
 * Single Shared Voice Input Hook for all Focentia entry points.
 * Drives:
 * - Audio capture (`getUserMedia` + `MediaRecorder` Opus 56 kbps)
 * - Real-time `AnalyserNode` for center-outward RMS waveform
 * - Language selector (`auto` default, `bn`, `en`) persisted across sessions
 * - States: IDLE, STARTING, LISTENING, TRANSCRIBING, ERROR (with Retry keeping audio)
 * - Cursor-safe NFC text insertion with Undo support (never overwrites, never auto-sends)
 */
export function useVoiceInput({
  uiLang = "en",
  editorRef,
  currentValue = "",
  onValueChange,
  onTranscript,
  onError,
  onStateChange,
}: UseVoiceInputOptions = {}) {
  const [voiceState, setVoiceState] = useState<VoiceState>("IDLE");
  const [languageMode, setLanguageModeState] = useState<VoiceLangMode>(() =>
    loadSavedVoiceLangMode("auto")
  );
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<VoiceErrorKind | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [isSupported, setIsSupported] = useState(true);

  const managerRef = useRef<VoiceSessionManager | null>(null);
  const savedSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const currentValueRef = useRef(currentValue);
  currentValueRef.current = currentValue;

  const editorRefLatest = useRef(editorRef);
  editorRefLatest.current = editorRef;

  const onValueChangeRef = useRef(onValueChange);
  onValueChangeRef.current = onValueChange;

  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;

  useEffect(() => {
    managerRef.current?.setUiLang(uiLang);
  }, [uiLang]);

  useEffect(() => {
    const manager = new VoiceSessionManager(
      {
        onTranscriptReady: (meta) => {
          setError(null);
          setErrorKind(null);
          setCanRetry(false);
          const clean = (meta.text || "").normalize("NFC").trim();
          if (clean) {
            if (onValueChangeRef.current) {
              insertTranscriptAtCursor({
                textarea: editorRefLatest.current?.current,
                currentValue: currentValueRef.current,
                transcript: clean,
                savedSelection: savedSelectionRef.current,
                onValueChange: onValueChangeRef.current,
              });
            }
            onTranscriptRef.current?.({ ...meta, text: clean });
          } else {
            onTranscriptRef.current?.({ ...meta, text: "" });
          }
          savedSelectionRef.current = null;
        },
        onStateChange: (nextState) => {
          setVoiceState(nextState);
          onStateChangeRef.current?.(nextState);
        },
        onAnalyserChange: (node) => {
          setAnalyserNode(node);
        },
        onMediaStreamChange: (stream) => {
          setMediaStream(stream);
        },
        onError: (msg, kind, retryAvailable) => {
          setError(msg);
          setErrorKind(kind);
          setCanRetry(retryAvailable);
          onErrorRef.current?.(msg, kind);
        },
      },
      loadSavedVoiceLangMode("auto")
    );
    manager.setUiLang(uiLang);
    managerRef.current = manager;
    setIsSupported(manager.isBrowserSupported());
    setLanguageModeState(manager.getLanguageMode());

    return () => {
      manager.destroy();
      managerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const captureCaretBeforeRecording = useCallback(() => {
    const el = editorRefLatest.current?.current;
    if (el) {
      const len = (currentValueRef.current || el.value || "").length;
      const start = typeof el.selectionStart === "number" ? el.selectionStart : len;
      const end = typeof el.selectionEnd === "number" ? el.selectionEnd : start;
      savedSelectionRef.current = { start, end };
    } else {
      const len = (currentValueRef.current || "").length;
      savedSelectionRef.current = { start: len, end: len };
    }
  }, []);

  const setLanguageMode = useCallback((mode: SupportedSpeechLang) => {
    const normalized = normalizeVoiceLangMode(mode);
    setLanguageModeState(normalized);
    managerRef.current?.setLanguageMode(normalized);
  }, []);

  const cycleLanguageMode = useCallback(() => {
    setLanguageModeState((prev) => {
      const next = getNextVoiceLangMode(prev);
      managerRef.current?.setLanguageMode(next);
      return next;
    });
  }, []);

  const startListening = useCallback(
    async (options?: { language?: SupportedSpeechLang; noiseSuppression?: boolean }) => {
      setError(null);
      setErrorKind(null);
      setCanRetry(false);
      captureCaretBeforeRecording();
      await managerRef.current?.start(options);
    },
    [captureCaretBeforeRecording]
  );

  const stopListening = useCallback(async () => {
    return await managerRef.current?.stop();
  }, []);

  const toggleListening = useCallback(async () => {
    if (voiceState === "LISTENING" || voiceState === "STARTING") {
      await stopListening();
    } else if (voiceState !== "TRANSCRIBING") {
      await startListening();
    }
  }, [voiceState, startListening, stopListening]);

  const retryTranscription = useCallback(async () => {
    setError(null);
    setErrorKind(null);
    return await managerRef.current?.retry();
  }, []);

  const dismissError = useCallback(() => {
    managerRef.current?.discardHeldAudio();
    setError(null);
    setErrorKind(null);
    setCanRetry(false);
  }, []);

  const abortListening = useCallback(() => {
    managerRef.current?.abort();
    setError(null);
    setErrorKind(null);
    setCanRetry(false);
    savedSelectionRef.current = null;
  }, []);

  const openMicPermissionSettings = useCallback(async () => {
    if (isNativePlatform()) {
      try {
        await FocentiaNative.openAppInfo();
        return;
      } catch {
        /* ignore */
      }
    }
    // Web: re-prompt via startListening
    await startListening();
  }, [startListening]);

  const isListening = voiceState === "LISTENING";
  const isStarting = voiceState === "STARTING";
  const isTranscribing = voiceState === "TRANSCRIBING";
  const hasError = voiceState === "ERROR" && Boolean(error);

  return {
    voiceState,
    isListening,
    isStarting,
    isTranscribing,
    hasError,
    error,
    errorKind,
    canRetry,
    isSupported,
    languageMode,
    setLanguageMode,
    cycleLanguageMode,
    analyserNode,
    mediaStream,
    startListening,
    stopListening,
    toggleListening,
    retryTranscription,
    dismissError,
    abortListening,
    openMicPermissionSettings,
  };
}
