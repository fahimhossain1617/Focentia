"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  NOTCH_PILL_SPECS,
  type NotchConfig,
  type NotchDisplayMetrics,
  type NotchPillSize,
} from "./types";
import type { NotchStrings } from "./notchStrings";

export type PreviewDemoState = "normal" | "chip" | "side_text" | "timer";

const DEFAULT_METRICS: NotchDisplayMetrics = {
  screenWidthDp: 412,
  statusBarHeightDp: 28,
  cutoutSafeTopDp: 28,
  hasCutout: false,
  cutoutLeftDp: 197,
  cutoutTopDp: 6,
  cutoutRightDp: 215,
  cutoutBottomDp: 24,
  isDebugBuild: false,
};

export function normalizePillSizeKey(
  raw: NotchPillSize | string | undefined
): "low" | "small" | "medium" | "high" {
  switch ((raw || "").trim().toLowerCase()) {
    case "low":
      return "low";
    case "medium":
      return "medium";
    case "high":
    case "large":
      return "high";
    default:
      return "small";
  }
}

/**
 * Exact 1:1 dp mirror of `NotchOverlayManager.computeTopInsetPx(cfg)` in Kotlin.
 */
export function computeNotchTopInsetDp(
  pillSize: NotchPillSize | string | undefined,
  verticalOffsetDp: number,
  statusBarHeightDp: number,
  cutoutSafeTopDp: number
): number {
  const spec = NOTCH_PILL_SPECS[normalizePillSizeKey(pillSize)];
  const baseTop = Math.max(statusBarHeightDp, cutoutSafeTopDp);
  const minSafeTop = Math.max(cutoutSafeTopDp, 6);
  const desired = baseTop - spec.topGrowOffsetDp + verticalOffsetDp;
  return Math.max(desired, minSafeTop);
}

/**
 * SVG/CSS replica of `NotchGloryView.kt` using the exact orb gradient, specular highlight,
 * blush, eyes, iris, glints, brows, mouth, and focus progress ring.
 */
function GloryReplicaFace({
  sizePx,
  accentHex,
  isDarkSurface,
  movementEnabled,
  demoState,
}: {
  sizePx: number;
  accentHex: string;
  isDarkSurface: boolean;
  movementEnabled: boolean;
  demoState: PreviewDemoState;
}) {
  const [blinking, setBlinking] = useState(false);

  useEffect(() => {
    if (!movementEnabled) {
      setBlinking(false);
      return;
    }
    const id = setInterval(() => {
      setBlinking(true);
      setTimeout(() => setBlinking(false), 165);
    }, 4200);
    return () => clearInterval(id);
  }, [movementEnabled]);

  const showRing = demoState === "timer";
  const ringStroke = Math.max(1.6, Math.min(4, sizePx * 0.085));
  const r = showRing ? sizePx / 2 - ringStroke * 1.45 : sizePx / 2 - 1.5;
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

  const uid = React.useId().replace(/:/g, "");
  const ringR = sizePx / 2 - ringStroke * 0.65;
  const ringCirc = 2 * Math.PI * ringR;

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox={`0 0 ${sizePx} ${sizePx}`}
      className={`shrink-0 ${movementEnabled ? "animate-[pulse_3.8s_ease-in-out_infinite]" : ""}`}
      style={{ overflow: "visible" }}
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

      {showRing && (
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
            strokeDashoffset={ringCirc * 0.34}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        </>
      )}

      {!isDarkSurface && !showRing && (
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
      {demoState === "timer" ? (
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
      {demoState === "side_text" ? (
        <path
          d={`M ${mouthCx - mw} ${mouthCy - r * 0.02} Q ${mouthCx} ${mouthCy + r * 0.19} ${mouthCx + mw} ${mouthCy - r * 0.02} Z`}
          fill="#FF4D79"
          stroke="#0F172A"
          strokeWidth={Math.max(1, r * 0.048)}
          strokeLinejoin="round"
        />
      ) : (
        <path
          d={`M ${mouthCx - mw * 0.9} ${mouthCy - r * 0.01} Q ${mouthCx} ${mouthCy + (demoState === "chip" ? r * 0.11 : r * 0.085)} ${mouthCx + mw * 0.9} ${mouthCy - r * 0.01}`}
          fill="none"
          stroke="#0F172A"
          strokeWidth={Math.max(1, r * 0.048)}
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function NotchPreviewCard({
  config,
  isDarkNotch,
  accentHex,
  isBn,
  strings,
  displayMetrics,
}: {
  config: NotchConfig;
  isDarkNotch: boolean;
  accentHex: string;
  isBn: boolean;
  strings: NotchStrings;
  displayMetrics: NotchDisplayMetrics | null;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidthPx, setContainerWidthPx] = useState(340);
  const [demoState, setDemoState] = useState<PreviewDemoState>("normal");

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 120) setContainerWidthPx(w);
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const m = displayMetrics || DEFAULT_METRICS;
  const scale = containerWidthPx / Math.max(300, m.screenWidthDp);

  const sizeKey = normalizePillSizeKey(config.pillSize);
  const spec = NOTCH_PILL_SPECS[sizeKey];

  const topInsetDp = computeNotchTopInsetDp(
    config.pillSize,
    config.verticalOffsetDp,
    m.statusBarHeightDp,
    m.cutoutSafeTopDp
  );

  const hasText = demoState !== "normal";
  const pillText =
    demoState === "chip"
      ? isBn
        ? "YT ১২মি"
        : "YT 12m"
      : demoState === "side_text"
        ? isBn
          ? "এগিয়ে যাও"
          : "Keep going"
        : demoState === "timer"
          ? isBn
            ? "২৪:১৫"
            : "24:15"
          : "";

  const pillHeightPx = spec.heightDp * scale;
  const pillMinWidthPx = (hasText ? spec.activeMinWidthDp : spec.idleMinWidthDp) * scale;
  const glorySizePx = spec.glorySizeDp * scale;
  const padStartPx = (config.showGlory ? spec.padStartDp : spec.padEndDp) * scale;
  const padEndPx = spec.padEndDp * scale;
  const padVertPx = 3 * scale;
  const fontSizePx = spec.textSp * scale;
  const topOffsetPx = topInsetDp * scale;
  const statusHeightPx = m.statusBarHeightDp * scale;

  // Camera cutout geometry
  const cutoutW = m.hasCutout ? Math.max(10, (m.cutoutRightDp - m.cutoutLeftDp) * scale) : 18 * scale;
  const cutoutH = m.hasCutout ? Math.max(10, (m.cutoutBottomDp - m.cutoutTopDp) * scale) : 18 * scale;
  const cutoutTop = m.hasCutout ? m.cutoutTopDp * scale : Math.max(4, (statusHeightPx - cutoutH) / 2);
  const cutoutLeft = m.hasCutout ? m.cutoutLeftDp * scale : (containerWidthPx - cutoutW) / 2;

  const boxHeightPx = Math.max(96, Math.round(topOffsetPx + pillHeightPx + 24 * scale));

  const pillBg = isDarkNotch
    ? "linear-gradient(180deg, rgba(255,255,255,0.10) 0%, rgba(13,20,36,0.94) 35%, rgba(13,20,36,0.95) 100%)"
    : "linear-gradient(180deg, rgba(255,255,255,0.47) 0%, rgba(224,234,246,0.94) 38%, rgba(224,234,246,0.95) 100%)";
  const pillBorder = isDarkNotch ? "rgba(255,255,255,0.20)" : "rgba(165,188,218,0.62)";
  const pillTextColor = isDarkNotch ? "#F5F7FA" : "#111827";

  return (
    <div className="space-y-2.5">
      {/* Live scaled replica of the phone top + camera cutout + exact notch pill */}
      <div
        ref={containerRef}
        aria-hidden="true"
        className={`relative w-full rounded-2xl border border-[var(--color-border-subtle)] overflow-hidden select-none ${
          isDarkNotch
            ? "bg-gradient-to-b from-slate-900 to-slate-950"
            : "bg-gradient-to-b from-sky-100/90 to-slate-100"
        }`}
        style={{ height: `${boxHeightPx}px` }}
      >
        {/* Status bar row */}
        <div
          className={`absolute top-0 left-0 right-0 px-4 flex items-center justify-between font-medium ${
            isDarkNotch ? "text-white/65" : "text-slate-600"
          }`}
          style={{ height: `${statusHeightPx}px`, fontSize: `${Math.max(9, 11 * scale)}px` }}
        >
          <span>9:41</span>
          <span>84%</span>
        </div>

        {/* Realistic Camera Punch-Hole (real DisplayCutout if available) */}
        <div
          className="absolute rounded-full bg-black border border-white/15 shadow-inner"
          style={{
            left: `${cutoutLeft}px`,
            top: `${cutoutTop}px`,
            width: `${cutoutW}px`,
            height: `${cutoutH}px`,
          }}
        />

        {/* Real-dimensioned Notch Pill */}
        <div
          className="absolute left-1/2 -translate-x-1/2 flex items-center justify-center rounded-full shadow-lg backdrop-blur-md transition-all duration-150"
          style={{
            top: `${topOffsetPx}px`,
            height: `${pillHeightPx}px`,
            minWidth: `${pillMinWidthPx}px`,
            paddingLeft: `${padStartPx}px`,
            paddingRight: `${padEndPx}px`,
            paddingTop: `${padVertPx}px`,
            paddingBottom: `${padVertPx}px`,
            background: pillBg,
            border: `1px solid ${pillBorder}`,
            color: pillTextColor,
          }}
        >
          {config.showGlory && (
            <div style={{ marginRight: hasText ? `${8 * scale}px` : 0 }}>
              <GloryReplicaFace
                sizePx={glorySizePx}
                accentHex={accentHex}
                isDarkSurface={isDarkNotch}
                movementEnabled={config.gloryMovement}
                demoState={demoState}
              />
            </div>
          )}
          {hasText && (
            <span
              className="whitespace-nowrap font-medium leading-none tracking-tight"
              style={{ fontSize: `${fontSizePx}px` }}
            >
              {pillText}
            </span>
          )}
        </div>
      </div>

      {/* Small demo state cycler */}
      <div className="grid grid-cols-4 gap-1.5">
        {(
          [
            ["normal", strings.previewStateNormal],
            ["chip", strings.previewStateChip],
            ["side_text", strings.previewStateSideText],
            ["timer", strings.previewStateTimer],
          ] as [PreviewDemoState, string][]
        ).map(([key, label]) => {
          const active = demoState === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setDemoState(key)}
              className={`min-h-[32px] px-2 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)] border border-[var(--color-accent)]/40"
                  : "bg-[var(--color-surface)] border border-[var(--color-border-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
