"use client";

import React, { useEffect, useRef } from "react";
import styles from "./voice-assistant.module.css";

interface VoiceBottomArcProps {
  amplitudeRef: React.RefObject<number>;
  isListening?: boolean;
  isLight?: boolean;
  className?: string;
}

export const VoiceBottomArc: React.FC<VoiceBottomArcProps> = ({
  amplitudeRef,
  isListening = true,
  isLight = false,
  className = "",
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const glowLayerRef = useRef<HTMLDivElement | null>(null);
  const crestLayerRef = useRef<SVGPathElement | null>(null);

  useEffect(() => {
    let animId: number;
    let time = 0;
    let smoothedAmp = 0;

    const tick = () => {
      time += 0.02;
      const targetAmp = amplitudeRef.current || 0;
      smoothedAmp += (targetAmp - smoothedAmp) * 0.12;

      // Subtle breathing + audio response
      const breathe = Math.sin(time * 1.4) * 0.05;
      const totalIntensity = 0.75 + breathe + smoothedAmp * 0.45;
      const scaleY = 1.0 + smoothedAmp * 0.15 + Math.sin(time * 0.8) * 0.03;

      if (glowLayerRef.current) {
        glowLayerRef.current.style.opacity = Math.min(1.0, totalIntensity).toString();
        glowLayerRef.current.style.transform = `scaleY(${scaleY})`;
      }

      if (crestLayerRef.current) {
        crestLayerRef.current.style.opacity = Math.min(1.0, 0.65 + smoothedAmp * 0.45).toString();
      }

      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(animId);
    };
  }, [amplitudeRef]);

  return (
    <div className={`${styles.bottomArcContainer} ${className}`} ref={containerRef}>
      {/* 1. Deep atmospheric diffused glow reaching toward the orb */}
      <div className={styles.bottomUpwardGlow} ref={glowLayerRef} />

      {/* 2. Precision curved SVG Horizon with gradient strokes & blurs */}
      <svg
        className={styles.bottomArcSvg}
        viewBox="0 0 1440 380"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* Subtle soft-focus crest filter for smooth atmospheric blending */}
          <filter id="crestSoftFilter" x="-20%" y="-40%" width="140%" height="180%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="1.6" />
          </filter>
        </defs>

        {/* Ambient fill beneath the curve */}
        <path
          d="M -100 380 Q 720 120 1540 380 L 1540 400 L -100 400 Z"
          fill="var(--secondary-soft)"
          opacity={isLight ? "0.45" : "0.35"}
        />

        {/* Center gentle energy burst */}
        <path
          d="M 200 380 Q 720 160 1240 380 L 1240 400 L 200 400 Z"
          fill="var(--primary-soft)"
          opacity={isLight ? "0.55" : "0.45"}
        />

        {/* Soft diffused base glow curve */}
        <path
          d="M -60 380 Q 720 125 1500 380"
          stroke="var(--secondary)"
          strokeWidth="8"
          filter="url(#crestSoftFilter)"
          opacity="0.35"
        />

        {/* Subtle, softly blurred crest horizon line */}
        <path
          ref={crestLayerRef}
          d="M -40 380 Q 720 126 1480 380"
          stroke="var(--secondary-ink)"
          strokeWidth="1.8"
          filter="url(#crestSoftFilter)"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};
