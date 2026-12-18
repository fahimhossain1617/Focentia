"use client";

import React, { useEffect, useId, useState } from "react";

export type GloryFaceMood = "idle" | "happy" | "focus" | "chip" | "side_text" | "timer" | "caring";

/**
 * Real Glory face vector replica of `NotchGloryView.kt` (orb gradient, specular highlight,
 * blush, eyes, iris, glints, brows, mouth, and optional focus progress ring).
 *
 * IMPORTANT (Flicker fix): Never uses opacity-pulsing animations (like Tailwind `animate-pulse`).
 * Brightness stays 100% constant; subtle life comes from natural eye blinking and micro-scale only.
 */
export function GloryFaceSvg({
  sizePx,
  accentHex,
  isDarkSurface,
  movementEnabled,
  mood = "idle",
  showRing = false,
  progressFraction = 0.66,
  resting = false,
}: {
  sizePx: number;
  accentHex: string;
  isDarkSurface: boolean;
  movementEnabled: boolean;
  mood?: GloryFaceMood;
  showRing?: boolean;
  progressFraction?: number;
  resting?: boolean;
}) {
  const [blinking, setBlinking] = useState(false);

  useEffect(() => {
    if (!movementEnabled) {
      setBlinking(false);
      return;
    }
    const intervalMs = resting ? 7500 : 4200;
    let blinkTimeout: ReturnType<typeof setTimeout> | null = null;
    const id = setInterval(() => {
      setBlinking(true);
      blinkTimeout = setTimeout(() => setBlinking(false), 160);
    }, intervalMs);
    return () => {
      clearInterval(id);
      if (blinkTimeout) clearTimeout(blinkTimeout);
    };
  }, [movementEnabled, resting]);

  const effectiveRing = showRing || mood === "timer" || mood === "focus";
  const ringStroke = Math.max(1.6, Math.min(4, sizePx * 0.085));
  const r = effectiveRing ? sizePx / 2 - ringStroke * 1.45 : sizePx / 2 - 1.5;
  const cx = sizePx / 2;
  const cy = sizePx / 2;
  const eyeLx = cx - r * 0.33;
  const eyeRx = cx + r * 0.33;
  const eyeY = cy - r * 0.13;
  const eyeW = r * 0.165;
  const eyeH = r * 0.195 * (blinking ? 0.16 : 1);
  const browY = eyeY - r * 0.25;
  const bw = r * 0.15;
  const mouthCx = cx;
  const mouthCy = cy + r * 0.1;
  const mw = r * 0.135;

  const uid = useId().replace(/:/g, "");
  const ringR = sizePx / 2 - ringStroke * 0.65;
  const ringCirc = 2 * Math.PI * ringR;
  const clampedProgress = Math.max(0.05, Math.min(1, progressFraction));

  const isFocusedMood = mood === "timer" || mood === "focus";
  const isOpenSmile = mood === "side_text" || mood === "happy";

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox={`0 0 ${sizePx} ${sizePx}`}
      className="shrink-0"
      style={{
        overflow: "visible",
        transition: "transform 300ms ease",
      }}
    >
      <defs>
        <radialGradient id={`orb_${uid}`} cx="36%" cy="32%" r="72%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="42%" stopColor="#F8FAFC" />
          <stop offset="82%" stopColor="#E2E8F0" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </radialGradient>
        <radialGradient id={`blush_${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(255,51,102,0.52)" />
          <stop offset="100%" stopColor="rgba(255,51,102,0)" />
        </radialGradient>
      </defs>

      {effectiveRing && (
        <>
          <circle
            cx={cx}
            cy={cy}
            r={ringR}
            fill="none"
            stroke={isDarkSurface ? "rgba(255,255,255,0.18)" : "rgba(34,58,94,0.16)"}
            strokeWidth={ringStroke}
          />
          <circle
            cx={cx}
            cy={cy}
            r={ringR}
            fill="none"
            stroke={accentHex}
            strokeWidth={ringStroke}
            strokeLinecap="round"
            strokeDasharray={ringCirc}
            strokeDashoffset={ringCirc * (1 - clampedProgress)}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        </>
      )}

      {!isDarkSurface && !effectiveRing && (
        <circle
          cx={cx}
          cy={cy + 0.6}
          r={r + 0.6}
          fill="none"
          stroke="rgba(30,41,59,0.17)"
          strokeWidth={Math.max(1.2, r * 0.11)}
        />
      )}

      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={`url(#orb_${uid})`}
        stroke={isDarkSurface ? "rgba(148,163,184,0.38)" : "rgba(71,85,105,0.58)"}
        strokeWidth={Math.max(1, r * 0.055)}
      />

      {/* Specular highlight */}
      <ellipse
        cx={cx - r * 0.38}
        cy={cy - r * 0.48}
        rx={r * 0.18}
        ry={r * 0.1}
        transform={`rotate(-28 ${cx - r * 0.38} ${cy - r * 0.48})`}
        fill="rgba(255,255,255,0.76)"
      />

      {/* Cheek blush */}
      <ellipse cx={cx - r * 0.57} cy={cy + r * 0.07} rx={r * 0.15} ry={r * 0.09} fill={`url(#blush_${uid})`} />
      <ellipse cx={cx + r * 0.57} cy={cy + r * 0.07} rx={r * 0.15} ry={r * 0.09} fill={`url(#blush_${uid})`} />

      {/* Brows */}
      {isFocusedMood ? (
        <path
          d={`M ${eyeLx - bw} ${browY - r * 0.01} L ${eyeLx + bw} ${browY + r * 0.03} M ${eyeRx + bw} ${browY - r * 0.01} L ${eyeRx - bw} ${browY + r * 0.03}`}
          fill="none"
          stroke="#334155"
          strokeWidth={Math.max(1, r * 0.048)}
          strokeLinecap="round"
        />
      ) : (
        <path
          d={`M ${eyeLx - bw} ${browY} Q ${eyeLx} ${browY - r * 0.09} ${eyeLx + bw} ${browY} M ${eyeRx - bw} ${browY} Q ${eyeRx} ${browY - r * 0.09} ${eyeRx + bw} ${browY}`}
          fill="none"
          stroke="#334155"
          strokeWidth={Math.max(1, r * 0.048)}
          strokeLinecap="round"
        />
      )}

      {/* Eyes */}
      <g>
        <ellipse cx={eyeLx} cy={eyeY} rx={eyeW} ry={eyeH} fill="#080D1A" />
        <ellipse cx={eyeLx} cy={eyeY + eyeH * 0.42} rx={eyeW * 0.68} ry={eyeH * 0.3} fill="rgba(2,132,199,0.45)" />
        <circle cx={eyeLx + eyeW * 0.24} cy={eyeY - eyeH * 0.28} r={Math.max(0.9, eyeW * 0.35)} fill="#FFFFFF" />

        <ellipse cx={eyeRx} cy={eyeY} rx={eyeW} ry={eyeH} fill="#080D1A" />
        <ellipse cx={eyeRx} cy={eyeY + eyeH * 0.42} rx={eyeW * 0.68} ry={eyeH * 0.3} fill="rgba(2,132,199,0.45)" />
        <circle cx={eyeRx + eyeW * 0.24} cy={eyeY - eyeH * 0.28} r={Math.max(0.9, eyeW * 0.35)} fill="#FFFFFF" />
      </g>

      {/* Mouth */}
      {isOpenSmile ? (
        <path
          d={`M ${mouthCx - mw} ${mouthCy - r * 0.02} Q ${mouthCx} ${mouthCy + r * 0.19} ${mouthCx + mw} ${mouthCy - r * 0.02} Z`}
          fill="#FF4D79"
          stroke="#0F172A"
          strokeWidth={Math.max(1, r * 0.048)}
          strokeLinejoin="round"
        />
      ) : (
        <path
          d={`M ${mouthCx - mw * 0.9} ${mouthCy - r * 0.01} Q ${mouthCx} ${mouthCy + (mood === "chip" || mood === "caring" ? r * 0.11 : r * 0.085)} ${mouthCx + mw * 0.9} ${mouthCy - r * 0.01}`}
          fill="none"
          stroke="#0F172A"
          strokeWidth={Math.max(1, r * 0.048)}
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
