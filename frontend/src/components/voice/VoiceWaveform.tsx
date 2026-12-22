'use client';

import React, { useEffect, useRef } from 'react';
import { broadcastSpeechActivity } from '@/hooks/useVoiceAmplitude';

export interface VoiceWaveformProps {
  /** Whether microphone capture is actively listening */
  active: boolean;
  /** Real Web Audio AnalyserNode connected to the active mic MediaStream */
  analyserNode?: AnalyserNode | null;
  /** Optional container class */
  className?: string;
}

// Center-outward propagation duration: 0.70s (within 0.6 to 0.8s brief spec)
const TRAVEL_DURATION_SEC = 0.70;
const HISTORY_SLOTS = 48; // Smooth time-advected spatial ring samples
const ATTACK_TAU_SEC = 0.040; // ~40 ms fast attack
const RELEASE_TAU_SEC = 0.200; // ~200 ms slower release
const SILENCE_DOT_PX = 3.0; // ~3px dot on silence
const MAX_BAR_PX = 32.0; // ~32px peak

export default function VoiceWaveform({
  active,
  analyserNode = null,
  className = '',
}: VoiceWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active) {
      broadcastSpeechActivity(false, 0);
      return;
    }

    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let animId: number | null = null;
    let lastStamp = performance.now();
    let sampleAccumulator = 0;
    const slotDuration = TRAVEL_DURATION_SEC / (HISTORY_SLOTS - 1);

    // Time-domain buffer for real RMS calculation from AnalyserNode
    const bufferLen = analyserNode ? analyserNode.fftSize : 1024;
    const timeData = new Uint8Array(new ArrayBuffer(bufferLen));

    // Adaptive noise floor & attack/release envelope
    let noiseFloor = 0.008;
    let measuredFloorFrames = 0;
    let envelope = 0;

    // Spatial history: index 0 is center (newest), HISTORY_SLOTS - 1 is outer edge (oldest)
    const history = new Float32Array(HISTORY_SLOTS);

    const handleResize = () => {
      if (!canvas || !container) return;
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(Math.floor(rect.width * dpr), 10);
      canvas.height = Math.max(Math.floor(rect.height * dpr), 32);
    };

    handleResize();
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    const render = (now: number) => {
      const dt = Math.min(Math.max((now - lastStamp) / 1000, 0.001), 0.08);
      lastStamp = now;

      // 1. Compute real microphone RMS from AnalyserNode
      let rms = 0;
      if (analyserNode) {
        analyserNode.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const sample = (timeData[i] - 128) / 128;
          sumSq += sample * sample;
        }
        rms = Math.sqrt(sumSq / timeData.length);
      }

      // 2. Measure and adapt noise floor
      if (measuredFloorFrames < 8) {
        // Initial calibration on opening frames
        noiseFloor = measuredFloorFrames === 0 ? Math.min(rms, 0.022) : Math.min(noiseFloor, rms);
        noiseFloor = Math.max(0.003, Math.min(noiseFloor, 0.025));
        measuredFloorFrames += 1;
      } else if (rms < noiseFloor * 1.35) {
        noiseFloor += (rms - noiseFloor) * 0.03;
        noiseFloor = Math.max(0.003, Math.min(noiseFloor, 0.025));
      }

      // 3. Subtract noise floor, apply gain, then sqrt() so soft speech is clearly visible
      const aboveFloor = Math.max(0, rms - noiseFloor);
      const gained = Math.min(1.0, aboveFloor * 8.5);
      const mappedLevel = Math.sqrt(gained);

      // 4. Fast attack (~40 ms) and slower release (~200 ms)
      const tau = mappedLevel > envelope ? ATTACK_TAU_SEC : RELEASE_TAU_SEC;
      const alpha = 1 - Math.exp(-dt / tau);
      envelope += (mappedLevel - envelope) * alpha;

      // Clean silence floor snap so silence renders crisp ~3px dots
      const centerLevel = envelope < 0.035 ? 0 : envelope;
      broadcastSpeechActivity(centerLevel > 0.08, centerLevel);

      // 5. Propagate outward from center to both edges over ~0.70s
      if (prefersReducedMotion) {
        history.fill(centerLevel);
      } else {
        sampleAccumulator += dt;
        const steps = Math.min(Math.floor(sampleAccumulator / slotDuration), 6);
        if (steps > 0) {
          sampleAccumulator -= steps * slotDuration;
          for (let s = 0; s < steps; s++) {
            for (let i = HISTORY_SLOTS - 1; i >= 1; i--) {
              history[i] = history[i - 1];
            }
            history[0] = centerLevel;
          }
        } else {
          // Keep slot 0 continuously responsive
          history[0] = centerLevel;
        }
      }

      // 6. Draw mirrored dotted/bar waveform (same design & colors)
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.width / dpr;
      const height = canvas.height / dpr;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const isDark =
        document.documentElement.classList.contains('dark') ||
        document.documentElement.getAttribute('data-theme') === 'dark';

      const baseRgb = isDark ? '245, 247, 250' : '17, 24, 39';
      const barWidth = 2.4;
      const gap = 3.2;
      const step = barWidth + gap;

      // Odd number of bars ensures a true center bar at (totalBars - 1) / 2
      let totalBars = Math.max(Math.floor((width - 12) / step), 15);
      if (totalBars % 2 === 0) totalBars -= 1;

      const startX = (width - totalBars * step + gap) / 2 + barWidth / 2;
      const centerY = height / 2;
      const centerIdx = (totalBars - 1) / 2;
      const maxUsableHeight = Math.min(MAX_BAR_PX, height - 2);

      for (let i = 0; i < totalBars; i++) {
        const x = startX + i * step;
        // Mirrored normalized distance from center: 0.0 (center) -> 1.0 (edges)
        const distNorm = Math.abs(i - centerIdx) / Math.max(centerIdx, 1);

        // Interpolate spatial history slot
        const exactSlot = distNorm * (HISTORY_SLOTS - 1);
        const lowIdx = Math.floor(exactSlot);
        const highIdx = Math.min(lowIdx + 1, HISTORY_SLOTS - 1);
        const frac = exactSlot - lowIdx;
        const rawSlotLevel = history[lowIdx] * (1 - frac) + history[highIdx] * frac;

        // Fade height and alpha gracefully toward outer edges
        const edgeHeightEnvelope = 1.0 - Math.pow(distNorm, 1.15) * 0.72;
        const edgeAlpha = 0.92 - Math.pow(distNorm, 1.2) * 0.56;

        let barHeight = SILENCE_DOT_PX;
        if (rawSlotLevel > 0.01) {
          barHeight =
            SILENCE_DOT_PX +
            rawSlotLevel * (maxUsableHeight - SILENCE_DOT_PX) * edgeHeightEnvelope;
        }
        barHeight = Math.max(SILENCE_DOT_PX, Math.min(barHeight, maxUsableHeight));

        const y = centerY - barHeight / 2;
        const radius = barWidth / 2;

        ctx.fillStyle = `rgba(${baseRgb}, ${edgeAlpha.toFixed(3)})`;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(x - radius, y, barWidth, barHeight, radius);
        } else {
          ctx.rect(x - radius, y, barWidth, barHeight);
        }
        ctx.fill();
      }

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      if (animId !== null) {
        cancelAnimationFrame(animId);
      }
      resizeObserver.disconnect();
      broadcastSpeechActivity(false, 0);
    };
  }, [active, analyserNode]);

  if (!active) return null;

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-[34px] flex items-center justify-center pointer-events-none select-none overflow-hidden ${className}`}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}
