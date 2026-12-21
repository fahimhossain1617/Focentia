"use client";

import React, { useState } from "react";
import { GloryFaceSvg, type GloryFaceMood } from "./GloryFaceSvg";
import type { NotchConfig } from "./types";
import type { NotchStrings } from "./notchStrings";

export type PreviewDemoState = "normal" | "chip" | "side_text" | "timer";

function demoStateToMood(demoState: PreviewDemoState): GloryFaceMood {
  switch (demoState) {
    case "chip":
      return "chip";
    case "side_text":
      return "side_text";
    case "timer":
      return "timer";
    default:
      return "idle";
  }
}

export function NotchPreviewCard({
  config,
  isDarkNotch,
  accentHex,
  isBn,
  strings,
  isDesktopPreview = false,
}: {
  config: NotchConfig;
  isDarkNotch: boolean;
  accentHex: string;
  isBn: boolean;
  strings: NotchStrings;
  isDesktopPreview?: boolean;
}) {
  const [demoState, setDemoState] = useState<PreviewDemoState>("normal");

  // Android ships Side Notch only; desktop retains its existing Top/Side choice.
  const isSide = !isDesktopPreview || config.placementMode === "side";
  const sizeScale = config.sizeScale || 48;

  const hasText = demoState !== "normal";
  const pillText =
    demoState === "chip"
      ? isBn
        ? "YT ১২মি"
        : "YT 12m"
      : demoState === "side_text"
        ? isBn
          ? "এগিয়ে যাও"
          : "Keep going"
        : demoState === "timer"
          ? isBn
            ? "২৪:১৫"
            : "24:15"
          : "";

  const mood = demoStateToMood(demoState);
  const sizeT = Math.max(0, Math.min(1, (sizeScale - 40) / 24));
  const ballPx = Math.round(sizeScale * 0.88);
  const ballGloryPx = Math.round(ballPx * 0.72);
  const topPillH = Math.round(24 + sizeT * 12);         // 24px..36px (sleek)
  const topBaseW = Math.round(112 + sizeT * 92);        // 112px..204px (clean elongated width)
  const topNotchW = hasText ? topBaseW + 52 : topBaseW;
  const topEar = 13;
  const topR = Math.round(10 + sizeT * 3);
  const topSvgW = topNotchW + topEar * 2;
  const topGloryPx = Math.round(16 + sizeT * 8);        // 16px..24px
  const topFontPx = +(10 + sizeT * 2).toFixed(1);

  const ballGlassBg = isDarkNotch ? "rgba(13,20,36,0.92)" : "rgba(224,235,248,0.92)";
  const solidNotchFill = isDarkNotch ? "#101828" : "#E4EEF9";
  const ballBorder = isDarkNotch ? "rgba(255,255,255,0.18)" : "rgba(148,175,210,0.62)";
  const ballTextColor = isDarkNotch ? "#F5F7FA" : "#111827";
  const statusTextColor = isDarkNotch ? "rgba(241,245,249,0.72)" : "#475569";

  const topNotchPath = `M 0 0 L ${topSvgW} 0 Q ${topSvgW - topEar} 0 ${topSvgW - topEar} ${topEar} L ${topSvgW - topEar} ${topPillH - topR} Q ${topSvgW - topEar} ${topPillH} ${topSvgW - topEar - topR} ${topPillH} L ${topEar + topR} ${topPillH} Q ${topEar} ${topPillH} ${topEar} ${topPillH - topR} L ${topEar} ${topEar} Q ${topEar} 0 0 0 Z`;

  return (
    <div className="space-y-2.5">
      {/* Live preview box — constant brightness, zero flicker, no idle-fade text */}
      <div
        aria-hidden="true"
        className={`relative w-full rounded-2xl border border-[var(--color-border-subtle)] overflow-hidden select-none ${
          isDarkNotch
            ? "bg-gradient-to-b from-slate-900 to-slate-950"
            : "bg-gradient-to-b from-sky-100/90 to-slate-100"
        }`}
        style={{ height: "126px" }}
      >
        {/* Status bar row */}
        <div
          className="absolute top-0 left-0 right-0 px-4 h-7 flex items-center justify-between text-[11px] font-medium"
          style={{ color: statusTextColor }}
        >
          <span>9:41</span>
          <span>84%</span>
        </div>

        {/* MODE A: SIDE BALL (Perfect circle with an adjacent inner-side message bubble) */}
        {isSide ? (
          <>
            <div
            className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-full shadow-md"
            style={{
              width: `${ballPx}px`,
              height: `${ballPx}px`,
              background: ballGlassBg,
              border: `1px solid ${ballBorder}`,
            }}
          >
            <GloryFaceSvg
              sizePx={ballGloryPx}
              accentHex={accentHex}
              isDarkSurface={isDarkNotch}
              movementEnabled={true}
              mood={mood}
              showRing={demoState === "timer"}
            />
            </div>
            {hasText && (
            <span
              className="absolute right-[calc(0.75rem+var(--side-ball-width,0px))] top-1/2 -translate-y-1/2 text-xs font-medium whitespace-nowrap rounded-full px-3 py-1.5 shadow-md"
              style={{
                "--side-ball-width": `${ballPx}px`,
                color: ballTextColor,
                background: ballGlassBg,
                border: `1px solid ${ballBorder}`,
              } as React.CSSProperties}
            >
              {pillText}
            </span>
            )}
          </>
        ) : isDesktopPreview ? (
          /* MODE B: PC TOP CONCAVE NOTCH (Single seamless SVG path, elongated sleek scaling) */
          <div
            className="absolute top-0 left-1/2 -translate-x-1/2 flex items-center justify-center"
            style={{
              width: `${topSvgW}px`,
              height: `${topPillH}px`,
              filter: isDarkNotch
                ? "drop-shadow(0 4px 10px rgba(0,0,0,0.34))"
                : "drop-shadow(0 3px 8px rgba(15,23,42,0.12))",
            }}
          >
            <svg
              width={topSvgW}
              height={topPillH}
              viewBox={`0 0 ${topSvgW} ${topPillH}`}
              className="absolute inset-0 pointer-events-none"
              aria-hidden="true"
            >
              <path d={topNotchPath} fill={solidNotchFill} />
            </svg>
            <div className="relative z-10 flex items-center justify-center gap-2 px-4">
              <GloryFaceSvg
                sizePx={topGloryPx}
                accentHex={accentHex}
                isDarkSurface={isDarkNotch}
                movementEnabled={true}
                mood={mood}
                showRing={demoState === "timer"}
              />
              {hasText && (
                <span
                  className="whitespace-nowrap font-medium leading-none"
                  style={{ color: ballTextColor, fontSize: `${topFontPx}px` }}
                >
                  {pillText}
                </span>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Preview demo tabs */}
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
