"use client";

import React, { useEffect, useId, useState } from "react";

type Phase = "orbit" | "merge" | "check";

/**
 * 4-Phase Orbit-to-Checkmark Success Animation:
 * (1) Two opposing comet dots orbit for 720ms
 * (2) Collapse into one center dot for 220ms
 * (3) Pop into solid primary circle over 360ms
 * (4) Draw crisp white checkmark stroke over 320ms
 */
export function OrbitSuccessBadge({ triggerKey = 0 }: { triggerKey?: number | string }) {
  const uid = useId().replace(/:/g, "");
  const [phase, setPhase] = useState<Phase>("orbit");

  useEffect(() => {
    setPhase("orbit");
    const mergeTimer = window.setTimeout(() => setPhase("merge"), 720);
    const checkTimer = window.setTimeout(() => setPhase("check"), 940);
    return () => {
      window.clearTimeout(mergeTimer);
      window.clearTimeout(checkTimer);
    };
  }, [triggerKey]);

  return (
    <div className="ff-ss-anim-box" aria-hidden="true">
      {phase === "orbit" && (
        <svg width="68" height="68" viewBox="0 0 68 68" fill="none">
          <defs>
            <linearGradient id={`t1_${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.95" />
            </linearGradient>
            <linearGradient id={`t2_${uid}`} x1="1" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="var(--secondary)" stopOpacity="0" />
              <stop offset="100%" stopColor="var(--secondary)" stopOpacity="0.95" />
            </linearGradient>
          </defs>
          <g className="ff-ss-orbit-g">
            <path
              d="M 18 34 A 16 16 0 0 1 34 18"
              stroke={`url(#t1_${uid})`}
              strokeWidth="4.5"
              strokeLinecap="round"
            />
            <circle cx="34" cy="18" r="4.2" fill="var(--primary)" />
            <path
              d="M 50 34 A 16 16 0 0 1 34 50"
              stroke={`url(#t2_${uid})`}
              strokeWidth="4.5"
              strokeLinecap="round"
            />
            <circle cx="34" cy="50" r="4.2" fill="var(--secondary)" />
          </g>
        </svg>
      )}

      {phase === "merge" && (
        <svg width="68" height="68" viewBox="0 0 68 68" fill="none">
          <circle className="ff-ss-center-dot" cx="34" cy="34" r="6" fill="var(--primary)" />
        </svg>
      )}

      {phase === "check" && (
        <svg width="68" height="68" viewBox="0 0 68 68" fill="none">
          <circle className="ff-ss-solid-circle" cx="34" cy="34" r="26" fill="var(--primary)" />
          <path
            className="ff-ss-check-stroke"
            d="M23 34.5 L30.5 42 L45.5 27"
            stroke="#FFFFFF"
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </div>
  );
}
