'use client';

import React, { useEffect, useRef } from 'react';

export type GloryVoiceWaveMode = 'listening' | 'processing' | 'muted';

export interface GloryVoiceWaveCanvasProps {
  analyser: AnalyserNode | null;
  mode: GloryVoiceWaveMode;
  isLight: boolean;
  reducedMotion?: boolean;
  height?: number;
}

const RISE_TAU_SEC = 0.12;
const FALL_TAU_SEC = 0.45;

/**
 * Soft bottom radial-gradient glow for Glory Voice Mode.
 * - Zero wave lines, zero stripes, zero hard edges.
 * - Animates ONLY GPU-composited `transform` and `opacity` (no blur filter animation).
 * - Dark mode (#0A0E1A): #223A5E, #3A67B0, #4F8CF7, #8AAEE0, faint indigo #5B5BD6.
 * - Light mode (#F3F6FB): #D2E0F2, #AFC8F0, #8AAEE0, #4A6C9B, faint periwinkle #B9BDF5.
 */
export function GloryVoiceWaveCanvas({
  analyser,
  mode,
  isLight,
  reducedMotion = false,
}: GloryVoiceWaveCanvasProps) {
  const voiceLiftRef = useRef<HTMLDivElement | null>(null);
  const cloudARef = useRef<HTMLDivElement | null>(null);
  const cloudBRef = useRef<HTMLDivElement | null>(null);
  const cloudCRef = useRef<HTMLDivElement | null>(null);
  const cloudDRef = useRef<HTMLDivElement | null>(null);

  const analyserRef = useRef<AnalyserNode | null>(analyser);
  const modeRef = useRef<GloryVoiceWaveMode>(mode);
  const reducedMotionRef = useRef<boolean>(reducedMotion);

  const sampleBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const smoothedLevelRef = useRef<number>(0);
  const lastFrameMsRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);

  analyserRef.current = analyser;
  modeRef.current = mode;
  reducedMotionRef.current = reducedMotion;

  useEffect(() => {
    if (analyser) {
      sampleBufRef.current = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
    } else {
      sampleBufRef.current = null;
    }
  }, [analyser]);

  useEffect(() => {
    const applyRestingFrame = () => {
      const m = modeRef.current;
      const baseOpacity = m === 'muted' ? 0.45 : m === 'processing' ? 0.85 : 0.78;
      if (voiceLiftRef.current) {
        voiceLiftRef.current.style.transform = 'translate3d(0, 0, 0) scaleY(1)';
        voiceLiftRef.current.style.opacity = String(baseOpacity);
      }
      if (cloudARef.current) {
        cloudARef.current.style.transform = 'translate3d(0, 0, 0) scale(1)';
        cloudARef.current.style.opacity = '0.92';
      }
      if (cloudBRef.current) {
        cloudBRef.current.style.transform = 'translate3d(0, 0, 0) scale(1)';
        cloudBRef.current.style.opacity = '0.78';
      }
      if (cloudCRef.current) {
        cloudCRef.current.style.transform = 'translate3d(0, 0, 0) scale(1)';
        cloudCRef.current.style.opacity = '0.68';
      }
      if (cloudDRef.current) {
        cloudDRef.current.style.transform = 'translate3d(0, 0, 0) scale(1)';
        cloudDRef.current.style.opacity = '0.52';
      }
    };

    if (reducedMotion) {
      applyRestingFrame();
      return;
    }

    const tick = (nowMs: number) => {
      rafRef.current = null;
      const dtSec =
        lastFrameMsRef.current > 0
          ? Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMsRef.current) / 1000))
          : 1 / 60;
      lastFrameMsRef.current = nowMs;

      const activeMode = modeRef.current;
      let targetVoice = 0;

      if (activeMode === 'listening') {
        const node = analyserRef.current;
        if (node) {
          let buf = sampleBufRef.current;
          if (!buf || buf.length !== node.fftSize) {
            buf = new Float32Array(new ArrayBuffer(node.fftSize * 4));
            sampleBufRef.current = buf;
          }
          node.getFloatTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i += 1) {
            sumSq += buf[i] * buf[i];
          }
          const rms = Math.sqrt(sumSq / buf.length);
          const gated = Math.max(0, rms - 0.009);
          targetVoice = Math.min(1, Math.pow(gated * 6.5, 0.78));
        }
      } else if (activeMode === 'processing') {
        targetVoice = 0.22 + 0.08 * Math.sin((nowMs / 1000) * 1.6);
      } else {
        targetVoice = 0;
      }

      const current = smoothedLevelRef.current;
      const tau = targetVoice > current ? RISE_TAU_SEC : FALL_TAU_SEC;
      const alpha = 1 - Math.exp(-dtSec / tau);
      const voice = current + (targetVoice - current) * alpha;
      smoothedLevelRef.current = voice;

      const sec = nowMs / 1000;

      // Natural slow breathing & sideways drift (6-10s periods) + slow color shift (10-12s periods)
      const driftA = Math.sin(sec * ((Math.PI * 2) / 8.4)) * 3.2;
      const breathA = 1 + Math.sin(sec * ((Math.PI * 2) / 6.8)) * 0.035;

      const driftB = Math.sin(sec * ((Math.PI * 2) / 9.6) + 1.4) * 4.5;
      const breathB = 1 + Math.sin(sec * ((Math.PI * 2) / 7.5) + 0.8) * 0.04;
      const cycleB = 0.66 + 0.24 * Math.sin(sec * ((Math.PI * 2) / 10.8) + 0.5);

      const driftC = Math.cos(sec * ((Math.PI * 2) / 8.8) + 2.2) * 4.8;
      const breathC = 1 + Math.cos(sec * ((Math.PI * 2) / 7.2) + 1.1) * 0.045;
      const cycleC = 0.56 + 0.28 * Math.sin(sec * ((Math.PI * 2) / 11.6) + 2.4);

      const driftD = Math.sin(sec * ((Math.PI * 2) / 9.2) + 3.7) * 3.8;
      const cycleD = 0.42 + 0.28 * Math.cos(sec * ((Math.PI * 2) / 11.2) + 1.9);

      // Voice lifts & brightens gently without jumping or flashing
      const muteScale = activeMode === 'muted' ? 0.5 : 1;
      const liftY = -(voice * 16);
      const liftScaleY = 1 + voice * 0.16;
      const overallOpacity =
        (activeMode === 'muted' ? 0.46 : 0.78 + voice * 0.22);

      if (voiceLiftRef.current) {
        voiceLiftRef.current.style.transform = `translate3d(0, ${liftY.toFixed(2)}px, 0) scaleY(${liftScaleY.toFixed(3)})`;
        voiceLiftRef.current.style.opacity = overallOpacity.toFixed(3);
      }
      if (cloudARef.current) {
        cloudARef.current.style.transform = `translate3d(${driftA.toFixed(2)}%, 0, 0) scale(${breathA.toFixed(3)})`;
        cloudARef.current.style.opacity = (0.9 * muteScale + (1 - muteScale) * 0.65).toFixed(3);
      }
      if (cloudBRef.current) {
        cloudBRef.current.style.transform = `translate3d(${driftB.toFixed(2)}%, 0, 0) scale(${breathB.toFixed(3)})`;
        cloudBRef.current.style.opacity = (cycleB * muteScale + (1 - muteScale) * 0.45).toFixed(3);
      }
      if (cloudCRef.current) {
        cloudCRef.current.style.transform = `translate3d(${driftC.toFixed(2)}%, 0, 0) scale(${breathC.toFixed(3)})`;
        cloudCRef.current.style.opacity = (cycleC * muteScale + (1 - muteScale) * 0.35).toFixed(3);
      }
      if (cloudDRef.current) {
        cloudDRef.current.style.transform = `translate3d(${driftD.toFixed(2)}%, 0, 0) scale(${breathA.toFixed(3)})`;
        cloudDRef.current.style.opacity = (cycleD * muteScale + (1 - muteScale) * 0.25).toFixed(3);
      }

      if (!reducedMotionRef.current) {
        rafRef.current = window.requestAnimationFrame(tick);
      }
    };

    lastFrameMsRef.current = performance.now();
    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [reducedMotion]);

  // Exact theme radial cloud gradients fading to 0 alpha well before the top edge
  const cloudAGrad = isLight
    ? 'radial-gradient(ellipse 80% 76% at 50% 100%, rgba(175, 200, 240, 0.92) 0%, rgba(210, 224, 242, 0.68) 38%, rgba(243, 246, 251, 0) 76%)'
    : 'radial-gradient(ellipse 80% 76% at 50% 100%, rgba(58, 103, 176, 0.85) 0%, rgba(34, 58, 94, 0.56) 40%, rgba(10, 14, 26, 0) 76%)';

  const cloudBGrad = isLight
    ? 'radial-gradient(ellipse 68% 74% at 32% 100%, rgba(138, 174, 224, 0.66) 0%, rgba(175, 200, 240, 0.36) 44%, rgba(243, 246, 251, 0) 76%)'
    : 'radial-gradient(ellipse 68% 74% at 32% 100%, rgba(79, 140, 247, 0.62) 0%, rgba(58, 103, 176, 0.34) 42%, rgba(10, 14, 26, 0) 75%)';

  const cloudCGrad = isLight
    ? 'radial-gradient(ellipse 66% 72% at 68% 100%, rgba(74, 108, 155, 0.38) 0%, rgba(138, 174, 224, 0.34) 42%, rgba(243, 246, 251, 0) 75%)'
    : 'radial-gradient(ellipse 66% 72% at 68% 100%, rgba(138, 174, 224, 0.42) 0%, rgba(79, 140, 247, 0.30) 40%, rgba(10, 14, 26, 0) 74%)';

  const cloudDGrad = isLight
    ? 'radial-gradient(ellipse 64% 68% at 52% 100%, rgba(185, 189, 245, 0.56) 0%, rgba(210, 224, 242, 0.28) 45%, rgba(243, 246, 251, 0) 76%)'
    : 'radial-gradient(ellipse 64% 68% at 52% 100%, rgba(91, 91, 214, 0.44) 0%, rgba(58, 103, 176, 0.22) 44%, rgba(10, 14, 26, 0) 75%)';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-x-0 bottom-0 overflow-hidden z-0"
      style={{
        height: 'clamp(220px, 38vh, 420px)',
        WebkitMaskImage:
          'linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.16) 24%, rgba(0, 0, 0, 0.72) 56%, #000 100%)',
        maskImage:
          'linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.16) 24%, rgba(0, 0, 0, 0.72) 56%, #000 100%)',
      }}
    >
      <div
        ref={voiceLiftRef}
        className="absolute inset-x-[-14%] bottom-[-8%] top-0 will-change-transform"
        style={{ transformOrigin: '50% 100%' }}
      >
        <div
          ref={cloudARef}
          className="absolute inset-0 will-change-transform"
          style={{ background: cloudAGrad, transformOrigin: '50% 100%' }}
        />
        <div
          ref={cloudBRef}
          className="absolute inset-0 will-change-transform"
          style={{ background: cloudBGrad, transformOrigin: '35% 100%' }}
        />
        <div
          ref={cloudCRef}
          className="absolute inset-0 will-change-transform"
          style={{ background: cloudCGrad, transformOrigin: '65% 100%' }}
        />
        <div
          ref={cloudDRef}
          className="absolute inset-0 will-change-transform"
          style={{ background: cloudDGrad, transformOrigin: '50% 100%' }}
        />
      </div>
    </div>
  );
}

export default GloryVoiceWaveCanvas;
