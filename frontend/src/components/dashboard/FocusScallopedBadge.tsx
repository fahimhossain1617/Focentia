"use client";

import { useMemo } from "react";
import { formatDurationMinutes } from "../../lib/performance/calculations";
import styles from "./home-dashboard.module.css";

interface FocusScallopedBadgeProps {
  focusMinutes: number;
  breakMinutes: number;
  lang: "en" | "bn";
}

/**
 * Generates a smooth scalloped / wavy seal SVG path in code (26 rounded scallops).
 * Zero raster assets; theme-token filled with high-contrast text.
 */
function buildScallopPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  scallops = 26
): string {
  const totalPoints = scallops * 2;
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < totalPoints; i++) {
    const angle = (i * Math.PI * 2) / totalPoints - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push({
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    });
  }

  // Smooth closed quadratic Bézier curve through midpoints
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });

  const firstMid = mid(pts[pts.length - 1], pts[0]);
  let d = `M ${firstMid.x.toFixed(2)} ${firstMid.y.toFixed(2)}`;
  for (let i = 0; i < pts.length; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    const m = mid(curr, next);
    d += ` Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${m.x.toFixed(2)} ${m.y.toFixed(2)}`;
  }
  d += " Z";
  return d;
}

export default function FocusScallopedBadge({
  focusMinutes,
  breakMinutes,
  lang,
}: FocusScallopedBadgeProps) {
  const scallopPath = useMemo(() => buildScallopPath(64, 64, 60, 53.5, 26), []);
  // Show plain "0" (never "<1m") when there was no focus in the period.
  const hasFocus = Number.isFinite(focusMinutes) && Math.round(focusMinutes) >= 1;
  const formattedFocus = hasFocus
    ? formatDurationMinutes(focusMinutes, lang)
    : lang === "bn"
    ? "০"
    : "0";
  const formattedBreak = formatDurationMinutes(breakMinutes, lang);

  return (
    <div className={styles.scallopWrap}>
      <div
        className={styles.scallopSvgBox}
        role="img"
        aria-label={
          lang === "bn"
            ? `ফোকাস সময় ${formattedFocus}`
            : `Focus time ${formattedFocus}`
        }
      >
        <svg
          viewBox="0 0 128 128"
          width="100%"
          height="100%"
          aria-hidden="true"
          style={{ position: "absolute", inset: 0 }}
        >
          <path d={scallopPath} fill="var(--secondary)" />
        </svg>

        <div
          data-on-fill="true"
          style={{
            position: "relative",
            zIndex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "0 10px",
            color: "var(--on-secondary)",
          }}
        >
          <span
            className={styles.scallopValue}
            style={{
              fontSize: formattedFocus.length > 6 ? "17px" : undefined,
              color: "var(--on-secondary)",
            }}
          >
            {formattedFocus}
          </span>
          <span className={styles.scallopLabel} style={{ color: "var(--on-secondary)" }}>
            {lang === "bn" ? "ফোকাস" : "Focus"}
          </span>
        </div>
      </div>

      <span className={styles.breakSubline}>
        {lang === "bn" ? `বিরতি ${formattedBreak}` : `Break ${formattedBreak}`}
      </span>
    </div>
  );
}
