'use client';

import { useEffect, useRef, useCallback } from 'react';

/**
 * Custom event for broadcasting real AnalyserNode RMS amplitude to ambient glow consumers.
 */
export const SPEECH_ACTIVITY_EVENT = 'foscentia:speech-activity';

export interface SpeechActivityDetail {
  speaking: boolean;
  amplitude?: number;
}

export function broadcastSpeechActivity(speaking: boolean, amplitude?: number) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<SpeechActivityDetail>(SPEECH_ACTIVITY_EVENT, {
        detail: { speaking, amplitude },
      })
    );
  } catch {
    /* ignore */
  }
}

/**
 * Real-mic RMS amplitude tracker (no fake oscillator loop).
 */
export function useVoiceAmplitude(active: boolean) {
  const smoothedAmpRef = useRef<number>(0);
  const rawAmpRef = useRef<number>(0);
  const isSpeakingRef = useRef<boolean>(false);

  const reset = useCallback(() => {
    smoothedAmpRef.current = 0;
    rawAmpRef.current = 0;
    isSpeakingRef.current = false;
  }, []);

  useEffect(() => {
    if (!active) {
      reset();
      return;
    }
    if (typeof window === 'undefined') return;

    const handleSpeechActivity = (e: Event) => {
      const customEvent = e as CustomEvent<SpeechActivityDetail>;
      isSpeakingRef.current = Boolean(customEvent.detail?.speaking);
      if (
        typeof customEvent.detail?.amplitude === 'number' &&
        Number.isFinite(customEvent.detail.amplitude)
      ) {
        const clamped = Math.min(Math.max(customEvent.detail.amplitude, 0), 1);
        rawAmpRef.current = clamped;
        smoothedAmpRef.current = clamped;
      }
    };

    window.addEventListener(SPEECH_ACTIVITY_EVENT, handleSpeechActivity as EventListener);
    return () => {
      window.removeEventListener(SPEECH_ACTIVITY_EVENT, handleSpeechActivity as EventListener);
      reset();
    };
  }, [active, reset]);

  const getAmplitude = useCallback(() => smoothedAmpRef.current, []);

  return {
    getAmplitude,
    smoothedAmpRef,
    rawAmpRef,
  };
}
