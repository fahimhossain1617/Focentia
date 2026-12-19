"use client";

import React, { useState } from "react";
import { GloryFaceSvg, type GloryFaceMood } from "./GloryFaceSvg";
import { notchScaleFromSizeDp, type NotchConfig } from "./types";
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

  const isSide = config.placementMode === "side";
  const sizeScale = config.sizeScale || 48;
  const factor = notchScaleFromSizeDp(sizeScale);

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

  const cameraPillBg = "rgba(10,14,24,0.96)";
  const cameraPillBorder = "rgba(255,255,255,0.14)";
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

        {/* MODE A: SIDE BALL (Perfect circle with margin; stretches lengthwise into pill for messages) */}
        {isSide ? (
          <div
            className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center justify-center gap-2 rounded-full shadow-md"
            style={{
              minWidth: `${ballPx}px`,
              height: `${ballPx}px`,
              paddingLeft: hasText ? "12px" : "0px",
              paddingRight: hasText ? "6px" : "0px",
              background: ballGlassBg,
              border: `1px solid ${ballBorder}`,
              transition: "padding 260ms cubic-bezier(0.4, 0, 0.2, 1)",
            }}
          >
            {hasText && (
              <span
                className="text-xs font-medium whitespace-nowrap"
                style={{ color: ballTextColor }}
              >
                {pillText}
              </span>
            )}
            <GloryFaceSvg
              sizePx={ballGloryPx}
              accentHex={accentHex}
              isDarkSurface={isDarkNotch}
              movementEnabled={true}
              mood={mood}
              showRing={demoState === "timer"}
            />
          </div>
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
        ) : (
          /* MODE C: PHONE CAMERA-HUGGING TOP NOTCH (Image 6: Glory left, camera center uncovered, text right) */
          <div
            className="absolute top-2.5 left-1/2 -translate-x-1/2 flex items-center justify-center gap-2 rounded-full shadow-lg"
            style={{
              height: `${topPillH}px`,
              paddingLeft: "8px",
              paddingRight: "10px",
              background: cameraPillBg,
              border: `1px solid ${cameraPillBorder}`,
              color: "#F5F7FA",
            }}
          >
            <GloryFaceSvg
              sizePx={topGloryPx}
              accentHex={accentHex}
              isDarkSurface={true}
              movementEnabled={true}
              mood={mood}
              showRing={demoState === "timer"}
            />
            {/* Real front camera hole left uncovered in the middle */}
            <div
              className="rounded-full bg-black border border-white/15 shrink-0"
              style={{ width: "14px", height: "14px" }}
            />
            {hasText && (
              <span className="whitespace-nowrap text-[11px] font-medium leading-none">
                {pillText}
              </span>
            )}
          </div>
        )}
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
