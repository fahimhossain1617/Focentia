"use client";

import React, { useEffect, useRef, useState } from "react";
import { GloryFaceSvg, type GloryFaceMood } from "./GloryFaceSvg";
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
  displayMetrics,
  isDesktopPreview = false,
}: {
  config: NotchConfig;
  isDarkNotch: boolean;
  accentHex: string;
  isBn: boolean;
  strings: NotchStrings;
  displayMetrics: NotchDisplayMetrics | null;
  isDesktopPreview?: boolean;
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

  const cutoutW = m.hasCutout ? Math.max(10, (m.cutoutRightDp - m.cutoutLeftDp) * scale) : 18 * scale;
  const cutoutH = m.hasCutout ? Math.max(10, (m.cutoutBottomDp - m.cutoutTopDp) * scale) : 18 * scale;
  const cutoutTop = m.hasCutout ? m.cutoutTopDp * scale : Math.max(4, (statusHeightPx - cutoutH) / 2);
  const cutoutLeft = m.hasCutout ? m.cutoutLeftDp * scale : (containerWidthPx - cutoutW) / 2;

  const isSide = config.placementMode === "side";
  const isButtonOnly = config.displayStyle === "button_only";
  const dockLeft = config.sideDock === "left";

  const boxHeightPx = isSide
    ? 148
    : Math.max(100, Math.round(topOffsetPx + pillHeightPx + 26 * scale));

  const pillBg = isDarkNotch
    ? "linear-gradient(180deg, rgba(255,255,255,0.10) 0%, rgba(13,20,36,0.94) 35%, rgba(13,20,36,0.95) 100%)"
    : "linear-gradient(180deg, rgba(255,255,255,0.47) 0%, rgba(224,234,246,0.94) 38%, rgba(224,234,246,0.95) 100%)";
  const solidGlassBg = isDarkNotch ? "rgba(13,20,36,0.95)" : "rgba(224,234,246,0.95)";
  const pillBorder = isDarkNotch ? "rgba(255,255,255,0.20)" : "rgba(165,188,218,0.62)";
  const pillTextColor = isDarkNotch ? "#F5F7FA" : "#111827";

  const sideBtnSize =
    sizeKey === "low" ? 36 : sizeKey === "medium" ? 44 : sizeKey === "high" ? 48 : 40;
  const sideTopPx = 28 + ((boxHeightPx - 36 - sideBtnSize) * config.sideVerticalPercent) / 100;
  const mood = demoStateToMood(demoState);

  return (
    <div className="space-y-2.5">
      {/* Live scaled replica of the selected Notch mode (zero opacity flicker) */}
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

        {/* Camera punch-hole only for phone preview */}
        {!isDesktopPreview && (
          <div
            className="absolute rounded-full bg-black border border-white/15 shadow-inner"
            style={{
              left: `${cutoutLeft}px`,
              top: `${cutoutTop}px`,
              width: `${cutoutW}px`,
              height: `${cutoutH}px`,
            }}
          />
        )}

        {/* MODE A: SIDE NOTCH PREVIEW (Image 1 & 2 style) */}
        {isSide ? (
          <>
            <div
              className={`absolute flex items-center gap-2 transition-all duration-200 ${
                dockLeft ? "flex-row" : "flex-row-reverse"
              }`}
              style={{
                [dockLeft ? "left" : "right"]: 0,
                top: `${sideTopPx}px`,
              }}
            >
              {/* Docked edge-blended Glory button */}
              <div
                className="relative flex items-center justify-center shadow-lg"
                style={{
                  width: `${sideBtnSize + 4}px`,
                  height: `${sideBtnSize}px`,
                  background: solidGlassBg,
                  border: `1px solid ${pillBorder}`,
                  borderLeft: dockLeft ? "none" : `1px solid ${pillBorder}`,
                  borderRight: dockLeft ? `1px solid ${pillBorder}` : "none",
                  borderRadius: dockLeft ? "0 999px 999px 0" : "999px 0 0 999px",
                }}
              >
                <svg
                  width="8"
                  height="8"
                  viewBox="0 0 8 8"
                  className="pointer-events-none absolute -top-[7px]"
                  style={{ [dockLeft ? "left" : "right"]: 0 }}
                >
                  <path
                    d={dockLeft ? "M0,0 Q0,8 8,8 L0,8 Z" : "M8,0 Q8,8 0,8 L8,8 Z"}
                    fill={solidGlassBg}
                  />
                </svg>
                <svg
                  width="8"
                  height="8"
                  viewBox="0 0 8 8"
                  className="pointer-events-none absolute -bottom-[7px]"
                  style={{ [dockLeft ? "left" : "right"]: 0 }}
                >
                  <path
                    d={dockLeft ? "M0,8 Q0,0 8,0 L0,0 Z" : "M8,8 Q8,0 0,0 L8,0 Z"}
                    fill={solidGlassBg}
                  />
                </svg>
                {config.showGlory && (
                  <GloryFaceSvg
                    sizePx={Math.round(sideBtnSize * 0.68)}
                    accentHex={accentHex}
                    isDarkSurface={isDarkNotch}
                    movementEnabled={config.gloryMovement}
                    mood={mood}
                    showRing={demoState === "timer"}
                  />
                )}
              </div>

              {/* Speech-bubble popup when demoState has text */}
              {hasText && (
                <div
                  className="relative px-2.5 py-1 rounded-xl text-[11px] font-medium shadow-md whitespace-nowrap"
                  style={{
                    background: solidGlassBg,
                    border: `1px solid ${pillBorder}`,
                    color: pillTextColor,
                  }}
                >
                  <span
                    style={{
                      background: solidGlassBg,
                      [dockLeft ? "left" : "right"]: "-4px",
                    }}
                    className="absolute top-1/2 -translate-y-1/2 w-2 h-2 rotate-45"
                  />
                  {pillText}
                </div>
              )}
            </div>

            {/* Small faded resting-state indicator on opposite corner */}
            {config.idleFadeEnabled && (
              <div
                className="absolute bottom-2.5 flex items-center gap-1.5 text-[10px] font-medium"
                style={{
                  [dockLeft ? "right" : "left"]: "12px",
                  color: isDarkNotch ? "rgba(255,255,255,0.52)" : "rgba(51,65,85,0.65)",
                }}
              >
                <span
                  className="inline-flex items-center justify-center rounded-full"
                  style={{
                    width: "22px",
                    height: "22px",
                    background: solidGlassBg,
                    border: `1px solid ${pillBorder}`,
                    opacity: 0.42,
                  }}
                >
                  {config.showGlory && (
                    <GloryFaceSvg
                      sizePx={15}
                      accentHex={accentHex}
                      isDarkSurface={isDarkNotch}
                      movementEnabled={false}
                      mood="idle"
                    />
                  )}
                </span>
                <span>
                  {strings.previewFadedLabel} ({config.idleFadeDelaySec}s)
                </span>
              </div>
            )}
          </>
        ) : isDesktopPreview && !isButtonOnly ? (
          /* MODE B: PC TOP CONCAVE MACBOOK NOTCH PREVIEW (Image 3 style) */
          <div className="absolute top-0 left-1/2 -translate-x-1/2 flex items-start">
            <svg width="12" height="12" viewBox="0 0 12 12" className="shrink-0">
              <path d="M0,0 L12,0 L12,12 C12,5.37 6.63,0 0,0 Z" fill={solidGlassBg} />
            </svg>
            <div
              className="flex items-center justify-center gap-2 px-3.5 py-1.5 shadow-lg transition-all duration-150"
              style={{
                minWidth: hasText ? "132px" : "104px",
                height: "32px",
                background: solidGlassBg,
                borderLeft: `1px solid ${pillBorder}`,
                borderRight: `1px solid ${pillBorder}`,
                borderBottom: `1px solid ${pillBorder}`,
                borderRadius: "0 0 14px 14px",
                color: pillTextColor,
              }}
            >
              {config.showGlory && (
                <GloryFaceSvg
                  sizePx={20}
                  accentHex={accentHex}
                  isDarkSurface={isDarkNotch}
                  movementEnabled={config.gloryMovement}
                  mood={mood}
                  showRing={demoState === "timer"}
                />
              )}
              {hasText && (
                <span className="whitespace-nowrap text-[11px] font-medium leading-none">
                  {pillText}
                </span>
              )}
            </div>
            <svg width="12" height="12" viewBox="0 0 12 12" className="shrink-0">
              <path d="M12,0 L0,0 L0,12 C0,5.37 5.37,0 12,0 Z" fill={solidGlassBg} />
            </svg>
          </div>
        ) : isButtonOnly ? (
          /* MODE C: TOP BUTTON-ONLY PREVIEW */
          <div
            className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 transition-all duration-150"
            style={{ top: `${topOffsetPx}px` }}
          >
            <div
              className="flex items-center justify-center rounded-full shadow-lg"
              style={{
                width: `${sideBtnSize}px`,
                height: `${sideBtnSize}px`,
                background: pillBg,
                border: `1px solid ${pillBorder}`,
              }}
            >
              {config.showGlory && (
                <GloryFaceSvg
                  sizePx={Math.round(sideBtnSize * 0.68)}
                  accentHex={accentHex}
                  isDarkSurface={isDarkNotch}
                  movementEnabled={config.gloryMovement}
                  mood={mood}
                  showRing={demoState === "timer"}
                />
              )}
            </div>
            {hasText && (
              <span
                className="px-2.5 py-0.5 rounded-full text-[10.5px] font-medium shadow-md"
                style={{
                  background: solidGlassBg,
                  border: `1px solid ${pillBorder}`,
                  color: pillTextColor,
                }}
              >
                {pillText}
              </span>
            )}
          </div>
        ) : (
          /* MODE D: PHONE TOP NOTCH FULL PILL (exact existing behavior, zero flicker) */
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
                <GloryFaceSvg
                  sizePx={glorySizePx}
                  accentHex={accentHex}
                  isDarkSurface={isDarkNotch}
                  movementEnabled={config.gloryMovement}
                  mood={mood}
                  showRing={demoState === "timer"}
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
        )}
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
