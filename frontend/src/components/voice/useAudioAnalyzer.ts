"use client";

import { useEffect, useRef, useState, useCallback } from "react";

export interface AudioAnalyzerState {
  isInitialized: boolean;
  hasPermission: boolean;
  error: string | null;
  amplitude: number;
}

let sharedAudioContext: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    if (!sharedAudioContext || sharedAudioContext.state === "closed") {
      sharedAudioContext = new AudioCtx();
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

export function useAudioAnalyzer(
  isActive: boolean = false,
  _isSpeakingActive: boolean = false,
  externalStream?: MediaStream | null
) {
  const [state, setState] = useState<AudioAnalyzerState>({
    isInitialized: false,
    hasPermission: false,
    error: null,
    amplitude: 0,
  });

  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const isSelfCreatedStreamRef = useRef<boolean>(false);
  const dataArrayRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const smoothedAmplitudeRef = useRef<number>(0);
  const rawAmplitudeRef = useRef<number>(0);

  const cleanup = useCallback(() => {
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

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

    if (mediaStreamRef.current && isSelfCreatedStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
    }
    mediaStreamRef.current = null;
    isSelfCreatedStreamRef.current = false;

    if (sharedAudioContext && sharedAudioContext.state === "running") {
      sharedAudioContext.suspend().catch(() => {});
    }

    dataArrayRef.current = null;
    smoothedAmplitudeRef.current = 0;
    rawAmplitudeRef.current = 0;
  }, []);

  const startAnalyzer = useCallback(async () => {
    cleanup();

    try {
      const stream = externalStream || null;
      if (!stream) {
        setState({
          isInitialized: false,
          hasPermission: false,
          error: null,
          amplitude: 0,
        });
        return;
      }
      isSelfCreatedStreamRef.current = false;
      mediaStreamRef.current = stream;

      const audioContext = getOrCreateAudioContext();
      if (!audioContext) {
        throw new Error("AudioContext is not supported on this browser.");
      }

      if (audioContext.state === "suspended") {
        await audioContext.resume().catch(() => {});
      }

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.25;
      analyserRef.current = analyser;

      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);
      sourceNodeRef.current = source;

      const dataArray = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      dataArrayRef.current = dataArray;

      setState({
        isInitialized: true,
        hasPermission: true,
        error: null,
        amplitude: 0,
      });

      let lastTime = performance.now();
      let noiseFloor = 0.008;

      const tick = (time: number) => {
        const dt = Math.min((time - lastTime) / 1000, 0.1);
        lastTime = time;

        if (analyserRef.current && dataArrayRef.current) {
          analyserRef.current.getByteTimeDomainData(dataArrayRef.current);
          let sumSq = 0;
          const len = dataArrayRef.current.length;
          for (let i = 0; i < len; i++) {
            const s = (dataArrayRef.current[i] - 128) / 128;
            sumSq += s * s;
          }
          const rms = Math.sqrt(sumSq / len);
          if (rms < noiseFloor * 1.35) {
            noiseFloor += (rms - noiseFloor) * 0.03;
            noiseFloor = Math.max(0.003, Math.min(noiseFloor, 0.025));
          }
          const mapped = Math.sqrt(Math.min(1, Math.max(0, rms - noiseFloor) * 8.5));
          rawAmplitudeRef.current = mapped;

          const tau = mapped > smoothedAmplitudeRef.current ? 0.04 : 0.20;
          smoothedAmplitudeRef.current +=
            (mapped - smoothedAmplitudeRef.current) * (1 - Math.exp(-dt / tau));
        }

        rafIdRef.current = requestAnimationFrame(tick);
      };

      rafIdRef.current = requestAnimationFrame(tick);
    } catch (err: unknown) {
      setState({
        isInitialized: false,
        hasPermission: false,
        error: err instanceof Error ? err.message : "Audio analyzer unavailable.",
        amplitude: 0,
      });
    }
  }, [cleanup, externalStream]);

  useEffect(() => {
    if (isActive) {
      void startAnalyzer();
    } else {
      cleanup();
      setState((prev) => ({ ...prev, amplitude: 0 }));
    }

    return () => {
      cleanup();
    };
  }, [isActive, startAnalyzer, cleanup]);

  return {
    ...state,
    smoothedAmplitudeRef,
    rawAmplitudeRef,
    retry: startAnalyzer,
    getMediaStream: () => mediaStreamRef.current,
  };
}
