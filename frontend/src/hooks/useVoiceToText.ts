'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import {
  VoiceSessionManager,
  type VoiceState,
  type SupportedSpeechLang,
} from '@/services/voice/voiceSessionManager';

export type { VoiceState, SupportedSpeechLang };

export interface UseVoiceToTextOptions {
  initialLang?: SupportedSpeechLang;
  /** Fired as each spoken segment is transcribed (in strict order) and on final commit */
  onTranscriptChange?: (fullText: string, newChunk: string) => void;
  /** Fired once when a recording session finishes (Stop / Pause) */
  onTranscriptFinalized?: (finalText: string, sessionDeltaChunk: string) => void;
  /** Fired when interim/processing status text updates */
  onInterimChange?: (interimText: string) => void;
  /** User-facing localized error callback */
  onError?: (error: string) => void;
  /** State machine transition callback */
  onStateChange?: (state: VoiceState) => void;
}

/**
 * Shared Voice-to-Text Hook (Groq Whisper `whisper-large-v3` via POST /api/transcribe).
 * All voice inputs across Focentia use this single hook/engine.
 */
export function useVoiceToText({
  initialLang = 'en-US',
  onTranscriptChange,
  onTranscriptFinalized,
  onInterimChange,
  onError,
  onStateChange,
}: UseVoiceToTextOptions = {}) {
  const [text, setText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [voiceState, setVoiceState] = useState<VoiceState>('IDLE');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const [lang, setLangState] = useState<SupportedSpeechLang>(initialLang);
  const [isSupported, setIsSupported] = useState(true);

  const managerRef = useRef<VoiceSessionManager | null>(null);
  const onTranscriptChangeRef = useRef(onTranscriptChange);
  const onTranscriptFinalizedRef = useRef(onTranscriptFinalized);
  const onInterimChangeRef = useRef(onInterimChange);
  const onErrorRef = useRef(onError);
  const onStateChangeRef = useRef(onStateChange);

  useEffect(() => {
    onTranscriptChangeRef.current = onTranscriptChange;
  }, [onTranscriptChange]);

  useEffect(() => {
    onTranscriptFinalizedRef.current = onTranscriptFinalized;
  }, [onTranscriptFinalized]);

  useEffect(() => {
    onInterimChangeRef.current = onInterimChange;
  }, [onInterimChange]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    onStateChangeRef.current = onStateChange;
  }, [onStateChange]);

  useEffect(() => {
    const manager = new VoiceSessionManager({
      onSegmentCommit: (fullText, newChunk) => {
        setText(fullText);
        onTranscriptChangeRef.current?.(fullText, newChunk);
      },
      onFinalCommit: (fullCommittedText, sessionDeltaChunk) => {
        setText(fullCommittedText);
        setInterimText('');
        onTranscriptChangeRef.current?.(fullCommittedText, '');
        onTranscriptFinalizedRef.current?.(fullCommittedText, sessionDeltaChunk);
      },
      onInterimChange: (interim) => {
        setInterimText(interim);
        onInterimChangeRef.current?.(interim);
      },
      onProcessingChange: (busy) => {
        setIsProcessing(busy);
      },
      onMediaStreamChange: (stream) => {
        setMediaStream(stream);
      },
      onStateChange: (newState) => {
        setVoiceState(newState);
        onStateChangeRef.current?.(newState);
      },
      onError: (errMsg) => {
        setError(errMsg);
        onErrorRef.current?.(errMsg);
      },
    });

    managerRef.current = manager;
    setIsSupported(manager.isBrowserSupported());

    return () => {
      manager.destroy();
      managerRef.current = null;
    };
  }, []);

  const isListening =
    voiceState === 'RECORDING' ||
    voiceState === 'STOPPING' ||
    voiceState === 'FINALIZING';
  const isPaused = voiceState === 'PAUSED';
  const isFinalizing = voiceState === 'STOPPING' || voiceState === 'FINALIZING';

  const setLang = useCallback((newLang: SupportedSpeechLang) => {
    setLangState(newLang);
    managerRef.current?.setLanguage(newLang);
  }, []);

  const startListening = useCallback(
    async (options?: {
      language?: SupportedSpeechLang;
      baseText?: string;
    }) => {
      setError(null);
      const targetLang = options?.language || lang;
      const base = options?.baseText !== undefined ? options.baseText : text;
      await managerRef.current?.start({
        language: targetLang,
        baseText: base,
      });
    },
    [lang, text]
  );

  const pauseListening = useCallback(async (): Promise<string> => {
    if (managerRef.current) {
      return await managerRef.current.pause();
    }
    return text;
  }, [text]);

  const resumeListening = useCallback(
    async (currentManualText?: string) => {
      setError(null);
      const base = currentManualText !== undefined ? currentManualText : text;
      await managerRef.current?.resume(base);
    },
    [text]
  );

  const stopListening = useCallback(async (): Promise<string> => {
    if (managerRef.current) {
      return await managerRef.current.stop();
    }
    return text;
  }, [text]);

  const abortListening = useCallback(() => {
    managerRef.current?.abort();
    setInterimText('');
    setIsProcessing(false);
  }, []);

  const setManualText = useCallback((newText: string) => {
    setText(newText);
    managerRef.current?.setManualBaseText(newText);
  }, []);

  return {
    text,
    setText,
    interimText,
    isListening,
    isPaused,
    isFinalizing,
    isProcessing,
    voiceState,
    lang,
    setLang,
    isSupported,
    mediaStream,
    error,
    setError,
    startListening,
    pauseListening,
    resumeListening,
    stopListening,
    abortListening,
    setManualText,
  };
}
