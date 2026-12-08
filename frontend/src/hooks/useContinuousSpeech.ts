'use client';

import { useCallback } from 'react';
import {
  useVoiceToText,
  type VoiceState,
} from '@/hooks/useVoiceToText';

export interface UseContinuousSpeechOptions {
  initialLang?: 'bn-BD' | 'en-US';
  /** Fired as segments are transcribed (live segment-by-segment) and on final commit */
  onTranscriptChange?: (text: string) => void;
  /** Explicit callback for finalized text commit on Stop / Pause */
  onTranscriptFinalized?: (finalText: string, newChunk: string) => void;
  /** User-facing error callback */
  onError?: (error: string) => void;
  /** State machine transition callback */
  onStateChange?: (state: VoiceState) => void;
}

export function useContinuousSpeech({
  initialLang = 'en-US',
  onTranscriptChange,
  onTranscriptFinalized,
  onError,
  onStateChange,
}: UseContinuousSpeechOptions = {}) {
  const {
    text,
    setText,
    interimText,
    isListening,
    isPaused,
    isFinalizing,
    isProcessing,
    voiceState,
    lang: rawLang,
    setLang: setRawLang,
    isSupported,
    startListening: baseStart,
    pauseListening,
    resumeListening,
    stopListening,
    abortListening,
    setManualText,
  } = useVoiceToText({
    initialLang,
    onTranscriptChange: (fullText) => {
      onTranscriptChange?.(fullText);
    },
    onTranscriptFinalized,
    onError,
    onStateChange,
  });

  const lang: 'bn-BD' | 'en-US' = rawLang === 'bn-BD' || rawLang === 'bn' ? 'bn-BD' : 'en-US';

  const setLang = useCallback(
    (newLang: 'bn-BD' | 'en-US') => {
      setRawLang(newLang);
    },
    [setRawLang]
  );

  const startListening = useCallback(
    (currentManualText?: string) => {
      void baseStart({
        language: lang,
        baseText: currentManualText !== undefined ? currentManualText : text,
      });
    },
    [baseStart, lang, text]
  );

  const toggleListening = useCallback(
    (currentManualText?: string) => {
      if (isListening) {
        void stopListening();
      } else if (isPaused) {
        void resumeListening(currentManualText);
      } else {
        startListening(currentManualText);
      }
    },
    [isListening, isPaused, stopListening, resumeListening, startListening]
  );

  const toggleLanguage = useCallback(() => {
    const nextLang: 'bn-BD' | 'en-US' = lang === 'bn-BD' ? 'en-US' : 'bn-BD';
    setLang(nextLang);
  }, [lang, setLang]);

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
    toggleListening,
    startListening,
    pauseListening,
    resumeListening,
    stopListening,
    abortListening,
    toggleLanguage,
    setManualText,
  };
}
