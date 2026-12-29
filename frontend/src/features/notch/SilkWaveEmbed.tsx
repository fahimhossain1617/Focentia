"use client";

import React, { useEffect, useRef } from "react";

export interface SilkWaveEmbedProps {
  /** Normalized voice loudness 0..1 */
  voiceLevel?: number;
  isDark: boolean;
  /** When false, pauses requestAnimationFrame cleanly (Section C6) */
  active?: boolean;
  /** Fixed height in px (default 180 per Section C4) */
  height?: number;
  className?: string;
}

interface SilkWaveWindow extends Window {
  SilkWaveAPI?: {
    setTheme?: (mode: "light" | "dark") => void;
    setVoiceLevel?: (level: number) => void;
    pause?: () => void;
    resume?: () => void;
  };
}

/**
 * Seamless transparent wrapper around Appendix 1 (/silk-wave.html).
 * Zero box, zero border, zero divider, zero shadow, zero background, pointer-events: none.
 * Never alters shaders, palettes, or CONFIG. Never shows a theme toggle.
 */
export function SilkWaveEmbed({
  voiceLevel = 0,
  isDark,
  active = true,
  height = 180,
  className = "",
}: SilkWaveEmbedProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialThemeRef = useRef<"dark" | "light">(isDark ? "dark" : "light");

  const getApi = () => {
    try {
      return (iframeRef.current?.contentWindow as SilkWaveWindow | null)?.SilkWaveAPI ?? null;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    const api = getApi();
    api?.setTheme?.(isDark ? "dark" : "light");
  }, [isDark]);

  useEffect(() => {
    const api = getApi();
    const clamped = Math.max(0, Math.min(1, Number(voiceLevel) || 0));
    api?.setVoiceLevel?.(active ? clamped : 0);
  }, [voiceLevel, active]);

  useEffect(() => {
    const api = getApi();
    if (active) api?.resume?.();
    else {
      api?.setVoiceLevel?.(0);
      api?.pause?.();
    }
  }, [active]);

  return (
    <iframe
      ref={iframeRef}
      title="Silk Wave"
      src={`/silk-wave.html?theme=${initialThemeRef.current}`}
      tabIndex={-1}
      aria-hidden="true"
      onLoad={() => {
        const api = getApi();
        api?.setTheme?.(isDark ? "dark" : "light");
        api?.setVoiceLevel?.(Math.max(0, Math.min(1, Number(voiceLevel) || 0)));
        if (active) api?.resume?.();
        else api?.pause?.();
      }}
      className={className}
      style={{
        display: "block",
        width: "100%",
        height: `${height}px`,
        border: "none",
        background: "transparent",
        backgroundColor: "transparent",
        boxShadow: "none",
        pointerEvents: "none",
        overflow: "hidden",
      }}
    />
  );
}

export default SilkWaveEmbed;
