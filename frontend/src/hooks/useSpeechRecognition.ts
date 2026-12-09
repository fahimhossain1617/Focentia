'use client';

import { useCallback } from 'react';
import {
  useVoiceToText,
  type VoiceState,
  type SupportedSpeechLang,
} from '@/hooks/useVoiceToText';

export type SpeechLanguage = SupportedSpeechLang;

interface UseSpeechRecognitionProps {
  onResult?: (text: string, isFinal: boolean, isFullReplacement?: boolean) => void;
  onInterimResult?: (text: string) => void;
  onError?: (error: string) => void;
  onStateChange?: (state: VoiceState) => void;
  language?: SpeechLanguage;
}

function readSavedSpeechLanguage(fallback: SpeechLanguage = 'bn-BD'): SpeechLanguage {
  if (typeof window === 'undefined') return fallback;
  try {
    const saved = localStorage.getItem('focusforge_speech_lang') as SpeechLanguage | null;
    if (saved === 'bn-BD' || saved === 'en-US' || saved === 'bn' || saved === 'en') {
      return saved;
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

export function useSpeechRecognition({
  onResult,
  onInterimResult,
  onError,
  onStateChange,
  language: initialLanguage,
}: UseSpeechRecognitionProps = {}) {
  const {
    text: transcript,
    interimText,
    isListening,
    isPaused,
    isFinalizing,
    isProcessing,
    voiceState,
    lang: speechLanguage,
    setLang,
    isSupported,
    mediaStream,
    error,
    setError,
    startListening: baseStart,
    pauseListening,
    resumeListening: baseResume,
    stopListening,
    abortListening,
    setManualText,
  } = useVoiceToText({
    initialLang: initialLanguage || readSavedSpeechLanguage('bn-BD'),
    onTranscriptChange: (_fullText, newChunk) => {
      if (newChunk) {
        onResult?.(newChunk, true, false);
      }
    },
    onInterimChange: (interim) => {
      onInterimResult?.(interim);
    },
    onError,
    onStateChange,
  });

  const setSpeechLanguage = useCallback(
    (newLang: SpeechLanguage) => {
      setLang(newLang);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('focusforge_speech_lang', newLang);
        } catch {
          /* ignore */
        }
      }
    },
    [setLang]
  );

  const cycleLanguage = useCallback(() => {
    const order: SpeechLanguage[] = ['auto', 'bn-BD', 'en-US'];
    const nextIdx = (order.indexOf(speechLanguage) + 1) % order.length;
    setSpeechLanguage(order[nextIdx]);
  }, [speechLanguage, setSpeechLanguage]);

  const startListening = useCallback(
    async (lang?: SpeechLanguage, options?: { reset?: boolean }) => {
      setError(null);
      const targetLang = lang || speechLanguage || 'auto';
      if (options?.reset !== false) {
        setManualText('');
      }
      await baseStart({
        language: targetLang,
        baseText: options?.reset !== false ? '' : transcript,
      });
    },
    [setError, speechLanguage, setManualText, baseStart, transcript]
  );

  const resumeListening = useCallback(async () => {
    await baseResume(transcript);
  }, [baseResume, transcript]);

  const resetTranscript = useCallback(() => {
    setManualText('');
  }, [setManualText]);

  const isRecovering = false;
  const isTranscribing = isFinalizing || (isProcessing && !transcript);
  const isVoiceGlowActive = isListening;
  const fullLiveText = transcript.trim();

  return {
    isSupported,
    isListening,
    isPaused,
    isRecovering,
    isTranscribing,
    isVoiceGlowActive,
    voiceState,
    transcript,
    interimText,
    fullLiveText,
    mediaStream,
    error,
    speechLanguage,
    setSpeechLanguage,
    cycleLanguage,
    startListening,
    pauseListening,
    resumeListening,
    stopListening,
    abortListening,
    resetTranscript,
    clearVoiceBuffersSilent: resetTranscript,
  };
}
