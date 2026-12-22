"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Pause, Play, RotateCcw } from "lucide-react";
import type { TimerStatus } from "../../lib/timer/timerEngine";
import { LivingTimerRing } from "./LivingTimerRing";

interface PhoneTimerRingProps {
  status: TimerStatus;
  elapsedSeconds: number;
  elapsedMs?: number;
  formattedTime: string;
  lang: "en" | "bn";
  isSaving: boolean;
  dimmed?: boolean;
  onPlay: () => void;
  onPause: () => void;
  onReset: () => void;
  onSave: () => void;
  onBack: () => void;
}

function readIsLightTheme(): boolean {
  if (typeof document === "undefined") return true;
  const root = document.documentElement;
  return root.classList.contains("light") || root.getAttribute("data-theme") === "light";
}

/**
 * Phone-only timer screen wrapper around the WebGL 3D glassy silk ribbon LivingTimerRing.
 * Header, HH:MM:SS readout, status subtitle, and control buttons are preserved unchanged.
 */
export default function PhoneTimerRing({
  status,
  elapsedSeconds,
  elapsedMs,
  formattedTime,
  lang,
  isSaving,
  dimmed = false,
  onPlay,
  onPause,
  onReset,
  onSave,
  onBack,
}: PhoneTimerRingProps) {
  const isBn = lang === "bn";
  const [isLight, setIsLight] = useState<boolean>(readIsLightTheme);
  const ringContainerRef = useRef<HTMLDivElement | null>(null);
  const [ringSize, setRingSize] = useState<number>(340);

  // Watch live theme toggles (Light <-> Dark)
  useEffect(() => {
    setIsLight(readIsLightTheme());
    const mo = new MutationObserver(() => {
      setIsLight(readIsLightTheme());
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    return () => mo.disconnect();
  }, []);

  // Measure ring container so LivingTimerRing fits narrow phones without overflow
  useEffect(() => {
    const el = ringContainerRef.current;
    if (!el || typeof window === "undefined") return;

    const updateSize = (width: number) => {
      if (width > 0) {
        setRingSize(Math.min(340, Math.max(240, Math.round(width))));
      }
    };

    updateSize(el.getBoundingClientRect().width);

    if (typeof ResizeObserver === "undefined") {
      const onResize = () => updateSize(el.getBoundingClientRect().width);
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        updateSize(entry.contentRect.width);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const statusLabel =
    status === "idle"
      ? isBn
        ? "প্রস্তুত"
        : "Ready"
      : status === "paused"
      ? isBn
        ? "বিরতি"
        : "Paused"
      : "";

  return (
    <div className="w-full min-h-[calc(100dvh-170px)] flex flex-col px-1 select-none">
      {/* Minimal Top Bar: Left Back circle, Centered Timer label, balanced spacer */}
      <div className="flex items-center justify-between w-full pt-1 pb-2 shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="ff-glass-icon-btn w-10 h-10 shrink-0"
          title={isBn ? "ফিরে যান" : "Back"}
          aria-label={isBn ? "ফিরে যান" : "Back"}
        >
          <ArrowLeft className="w-5 h-5" strokeWidth={2} />
        </button>

        <span className="text-sm font-semibold tracking-tight text-[var(--text-muted)]">
          {isBn ? "টাইমার" : "Timer"}
        </span>

        <div className="w-10 h-10 shrink-0" aria-hidden="true" />
      </div>

      {/* Balanced Center Stage matching Reference spacing */}
      <div className="flex-1 flex flex-col items-center justify-center gap-10 pb-8">
        {/* Ring Container */}
        <div
          ref={ringContainerRef}
          className="relative flex items-center justify-center w-[min(90vw,340px)] aspect-square"
        >
          {/* 3D WebGL Glassy Silk Ribbon Ring (zero outer fog/smoke halo) */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <LivingTimerRing
              status={status}
              elapsedMs={elapsedMs ?? elapsedSeconds * 1000}
              theme={isLight ? "light" : "dark"}
              size={ringSize}
              dimmed={dimmed}
            />
          </div>

          {/* Crisp Centered HH:MM:SS + calm state subtitle */}
          <div className="relative z-10 flex flex-col items-center justify-center text-center">
            <span
              className="text-[clamp(2.15rem,10vw,2.7rem)] font-medium tracking-tight text-[var(--text)] tabular-nums leading-none"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {formattedTime}
            </span>
            <span
              className="mt-2.5 text-xs font-medium text-[var(--text-muted)] h-4 transition-opacity duration-200"
              style={{ opacity: statusLabel ? 1 : 0 }}
            >
              {statusLabel || "\u00A0"}
            </span>
          </div>
        </div>

        {/* Perfectly Aligned Controls Row — ALL buttons share exact 54px height */}
        <div className="flex items-center justify-center gap-3.5 shrink-0">
          {status === "idle" ? (
            <button
              type="button"
              onClick={onPlay}
              aria-label={isBn ? "শুরু করুন" : "Start"}
              title={isBn ? "শুরু করুন" : "Start"}
              className="w-[56px] h-[56px] rounded-full bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] flex items-center justify-center cursor-pointer transition-colors shadow-none"
            >
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onReset}
                aria-label={isBn ? "রিসেট করুন" : "Reset"}
                title={isBn ? "রিসেট করুন" : "Reset"}
                className="w-[54px] h-[54px] rounded-full bg-[var(--surface)] hover:bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center cursor-pointer transition-colors"
                style={{
                  boxShadow: isLight
                    ? "0 2px 10px rgba(34, 58, 94, 0.08)"
                    : "none",
                }}
              >
                <RotateCcw className="w-[19px] h-[19px]" strokeWidth={1.9} />
              </button>

              <button
                type="button"
                onClick={status === "running" ? onPause : onPlay}
                aria-label={
                  status === "running"
                    ? isBn
                      ? "বিরতি"
                      : "Pause"
                    : isBn
                    ? "চালিয়ে যান"
                    : "Resume"
                }
                title={
                  status === "running"
                    ? isBn
                      ? "বিরতি"
                      : "Pause"
                    : isBn
                    ? "চালিয়ে যান"
                    : "Resume"
                }
                className="w-[54px] h-[54px] rounded-full bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] flex items-center justify-center cursor-pointer transition-colors shadow-none"
              >
                {status === "running" ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onSave}
                disabled={isSaving}
                className={`h-[54px] px-6 rounded-full bg-[var(--primary-soft)] hover:bg-[var(--secondary-soft)] text-[var(--text)] text-sm font-semibold flex items-center justify-center cursor-pointer disabled:opacity-50 transition-colors shadow-none whitespace-nowrap ${
                  isLight ? "border border-transparent" : "border border-[var(--border)]"
                }`}
              >
                {isSaving
                  ? isBn
                    ? "সেভ হচ্ছে..."
                    : "Saving..."
                  : isBn
                  ? "সেভ সেশন"
                  : "Save Session"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
