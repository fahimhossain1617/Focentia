"use client";

import React, { useEffect, useRef } from "react";
import { createSilkWave, type SilkWaveController } from "./voice-kit/silk-wave";
import "./voice-kit/ui.css";

export interface PurpleSilkWaveCanvasProps {
  /** Existing AnalyserNode (optional when rmsLevel / externalLevel is supplied). */
  analyser?: AnalyserNode | null;
  /** Real-time normalized RMS loudness (0..1) from voice-session.js. */
  externalLevel?: number;
  isDark: boolean;
  isActive?: boolean;
  className?: string;
}

export function PurpleSilkWaveCanvas({
  analyser = null,
  externalLevel,
  isDark,
  isActive = true,
  className = "",
}: PurpleSilkWaveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveRef = useRef<SilkWaveController | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(analyser);
  const externalLevelRef = useRef<number | undefined>(externalLevel);
  const isActiveRef = useRef<boolean>(isActive);

  analyserRef.current = analyser;
  externalLevelRef.current = externalLevel;
  isActiveRef.current = isActive;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const wave = createSilkWave(canvas, { light: !isDark });
    waveRef.current = wave;
    if (!wave) return;

    if (isActiveRef.current) {
      wave.start();
    }

    let rafId: number | null = null;
    let buf: Uint8Array<ArrayBuffer> | null = null;

    const tick = () => {
      rafId = null;
      const active = isActiveRef.current;
      const ext = externalLevelRef.current;
      const node = analyserRef.current;

      if (!active) {
        wave.setRms(0);
      } else if (typeof ext === "number") {
        wave.setRms(ext);
      } else if (node) {
        if (!buf || buf.length !== node.fftSize) {
          buf = new Uint8Array(new ArrayBuffer(node.fftSize));
        }
        node.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        wave.setRms(Math.sqrt(sum / buf.length));
      } else {
        wave.setRms(0);
      }

      if (!document.hidden && waveRef.current === wave) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      wave.stop();
      if (waveRef.current === wave) waveRef.current = null;
    };
  }, [isDark]);

  useEffect(() => {
    const wave = waveRef.current;
    if (!wave) return;
    if (isActive) {
      wave.start();
    } else {
      wave.setRms(0);
      wave.stop();
    }
  }, [isActive]);

  useEffect(() => {
    if (typeof externalLevel === "number" && waveRef.current) {
      waveRef.current.setRms(isActive ? externalLevel : 0);
    }
  }, [externalLevel, isActive]);

  return (
    <div className={`vwave ${className}`.trim()}>
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  );
}

export default PurpleSilkWaveCanvas;
