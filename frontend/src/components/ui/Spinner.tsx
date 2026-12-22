"use client";

import React from "react";
import styles from "./spinner.module.css";

export interface SpinnerProps {
  /** Diameter in pixels: 48 for screen loading, 20 inside buttons (default 20). */
  size?: number;
  /** "theme" uses #223A5E (light) / #8AAEE0 (dark); "current" inherits currentColor (e.g. inside filled primary buttons). */
  tone?: "theme" | "current";
  className?: string;
  label?: string;
}

/**
 * Shared two-ring comet loading spinner.
 * - Outer diameter = size; inner diameter = 0.73 * outer; stroke = ~4% of outer diameter.
 * - Each arc fades along ~270 degrees to transparent with rounded head, 180deg apart.
 * - Both rotate clockwise at 1 turn/second via transform only.
 * - Light theme head: #223A5E; Dark theme head: #8AAEE0.
 */
export function Spinner({
  size = 20,
  tone = "theme",
  className = "",
  label = "Loading",
}: SpinnerProps) {
  const outerSize = Math.max(12, Math.round(size));
  const stroke = Math.max(1.5, Number((outerSize * 0.04).toFixed(2)));
  const innerSize = Math.max(8, Number((outerSize * 0.73).toFixed(2)));

  return (
    <span
      role="status"
      aria-label={label}
      className={`${styles.root} ${tone === "current" ? styles.toneCurrent : ""} ${className}`.trim()}
      style={
        {
          width: `${outerSize}px`,
          height: `${outerSize}px`,
          "--ff-spinner-outer": `${outerSize}px`,
          "--ff-spinner-inner": `${innerSize}px`,
          "--ff-spinner-stroke": `${stroke}px`,
        } as React.CSSProperties
      }
    >
      <span className={`${styles.ring} ${styles.outer}`} aria-hidden="true">
        <span className={styles.capOuter} />
      </span>
      <span className={`${styles.ring} ${styles.inner}`} aria-hidden="true">
        <span className={styles.capInner} />
      </span>
    </span>
  );
}

export default Spinner;
