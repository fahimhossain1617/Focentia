'use client';

import React, { useEffect, useRef } from 'react';
import { createFigiOrb, type FigiOrbController } from '@/features/notch/voice-kit/figi-orb';
import '@/features/notch/voice-kit/ui.css';

export interface FigiVoiceOrbCanvasProps {
  /** Exact diameter (px) of the .orbwrap circle; canvas renders at circle * 600 / 232. */
  sizePx: number;
  /** Existing AnalyserNode from GloryVoiceChatScreen (never opens a second mic stream). */
  analyser: AnalyserNode | null;
  /** Whether the mic is currently muted/paused. */
  isMuted: boolean;
  /** True while AI is actively thinking or streaming a reply. */
  isSpeaking?: boolean;
  isLight: boolean;
  reducedMotion?: boolean;
}

/**
 * Integrates voice_kit/figi-orb.js verbatim over the live Figi video in .orbwrap.
 * - Canvas = circle diameter * 600 / 232 (90% orb ring stage).
 * - Feeds setLevel(min(1, rms * 6)) while speaking/mic active, and setLevel(null) otherwise.
 */
export function FigiVoiceOrbCanvas({
  sizePx,
  analyser,
  isMuted,
  isSpeaking = false,
  isLight,
  reducedMotion = false,
}: FigiVoiceOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const orbRef = useRef<FigiOrbController | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(analyser);
  const isMutedRef = useRef<boolean>(isMuted);
  const isSpeakingRef = useRef<boolean>(isSpeaking);
  const reducedMotionRef = useRef<boolean>(reducedMotion);

  analyserRef.current = analyser;
  isMutedRef.current = isMuted;
  isSpeakingRef.current = isSpeaking;
  reducedMotionRef.current = reducedMotion;

  const canvasBoxPx = Math.round(sizePx * (600 / 232));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const orb = createFigiOrb(canvas, { light: isLight });
    orbRef.current = orb;
    if (!orb) return;

    let rafId: number | null = null;
    let timeBuf: Uint8Array<ArrayBuffer> | null = null;

    const syncLevel = () => {
      rafId = null;
      const node = analyserRef.current;

      if (reducedMotionRef.current) {
        orb.setLevel(null);
      } else if (!isMutedRef.current && node) {
        if (!timeBuf || timeBuf.length !== node.fftSize) {
          timeBuf = new Uint8Array(new ArrayBuffer(node.fftSize));
        }
        node.getByteTimeDomainData(timeBuf);
        let sum = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          const v = (timeBuf[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / timeBuf.length);
        if (rms > 0.035) {
          orb.setLevel(Math.min(1, rms * 6));
        } else if (isSpeakingRef.current) {
          orb.setLevel(0.28);
        } else {
          orb.setLevel(null);
        }
      } else if (isSpeakingRef.current) {
        orb.setLevel(0.28);
      } else {
        orb.setLevel(null);
      }

      if (!document.hidden && orbRef.current === orb) {
        rafId = window.requestAnimationFrame(syncLevel);
      }
    };

    rafId = window.requestAnimationFrame(syncLevel);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      orb.destroy();
      if (orbRef.current === orb) orbRef.current = null;
    };
  }, [isLight]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        width: `${canvasBoxPx}px`,
        height: `${canvasBoxPx}px`,
        transform: 'translate(-50%, -50%)',
        pointerEvents: 'none',
        userSelect: 'none',
        zIndex: 3,
      }}
    />
  );
}

export default FigiVoiceOrbCanvas;
