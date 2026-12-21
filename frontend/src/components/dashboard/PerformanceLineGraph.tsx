"use client";

import { useId, useMemo, useState } from "react";
import { toBanglaDigits } from "../../lib/performance/dateRanges";
import type { PerformanceGraphPoint, PerformanceMode } from "../../lib/performance/types";
import styles from "./home-dashboard.module.css";

interface PerformanceLineGraphProps {
  mode: PerformanceMode;
  points: PerformanceGraphPoint[];
  bestPoint: PerformanceGraphPoint | null;
  lang: "en" | "bn";
}

interface PlotPt {
  x: number;
  y: number;
  data: PerformanceGraphPoint;
}

/**
 * Returns a natural value-mapped stroke color matching the owner's reference graph:
 * - Low (0..35): cool teal / blue
 * - Mid (35..65): soft green
 * - High (65..100): warm amber / yellow
 */
function scoreToColor(score: number): string {
  const s = Math.max(0, Math.min(100, score));
  if (s >= 70) return "#E8C547"; // warm yellow-amber
  if (s >= 50) return "#8CD97A"; // soft yellow-green
  if (s >= 30) return "#4DBEA6"; // green-teal
  return "#4A8FD9"; // cool blue-teal
}

/**
 * Monotone cubic Hermite spline (Fritsch-Carlson) clamped strictly between the
 * minimum and maximum of the real data points so it never overshoots.
 */
function buildMonotoneCubicPath(pts: PlotPt[], minY: number, maxY: number): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }

  const n = pts.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const dxi = Math.max(1e-3, pts[i + 1].x - pts[i].x);
    const dyi = pts[i + 1].y - pts[i].y;
    dx.push(dxi);
    dy.push(dyi);
    m.push(dyi / dxi);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        tangents[i] = t * a * m[i];
        tangents[i + 1] = t * b * m[i];
      }
    }
  }

  const clampY = (v: number) => Math.max(minY, Math.min(maxY, v));
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;

  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const cp1x = pts[i].x + h;
    const cp1y = clampY(pts[i].y + tangents[i] * h);
    const cp2x = pts[i + 1].x - h;
    const cp2y = clampY(pts[i + 1].y - tangents[i + 1] * h);
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`;
  }

  return d;
}

export default function PerformanceLineGraph({
  mode,
  points,
  bestPoint,
  lang,
}: PerformanceLineGraphProps) {
  const uid = useId().replace(/:/g, "");
  const [activeKey, setActiveKey] = useState<string | null>(null);

  // Compact height (~135-150dp on phone) matching the owner's reference graph proportions
  const viewW = 560;
  const viewH = 148;
  const padL = 32;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const plotW = viewW - padL - padR;
  const plotH = viewH - padT - padB;

  const yTicks = [0, 25, 50, 75, 100];

  const { allSlots, plottedSegments, allPlottedPts, isSparseOrFlat } = useMemo(() => {
    const count = Math.max(1, points.length);
    const slots = points.map((pt, idx) => {
      const x = count === 1 ? padL + plotW / 2 : padL + (idx / (count - 1)) * plotW;
      const hasScore = pt.score !== null && !pt.isFuture;
      const clampedScore = hasScore ? Math.max(0, Math.min(100, pt.score!)) : 0;
      const y = padT + plotH - (clampedScore / 100) * plotH;
      return { x, y, hasScore, data: pt };
    });

    const segments: PlotPt[][] = [];
    let current: PlotPt[] = [];
    for (const s of slots) {
      if (s.hasScore) {
        current.push({ x: s.x, y: s.y, data: s.data });
      } else if (current.length > 0) {
        segments.push(current);
        current = [];
      }
    }
    if (current.length > 0) segments.push(current);

    const plotted = slots
      .filter((s) => s.hasScore)
      .map((s) => ({ x: s.x, y: s.y, data: s.data }));

    const scores = plotted.map((p) => p.data.score ?? 0);
    const allEqualOrZero =
      scores.length > 0 && scores.every((v) => v === scores[0]);
    const sparseOrFlat = plotted.length < 3 || allEqualOrZero;

    return {
      allSlots: slots,
      plottedSegments: segments,
      allPlottedPts: plotted,
      isSparseOrFlat: sparseOrFlat,
    };
  }, [points, padL, padT, plotW, plotH]);

  const activeSlot = useMemo(() => {
    if (!activeKey) return null;
    return allPlottedPts.find((p) => p.data.key === activeKey) ?? null;
  }, [activeKey, allPlottedPts]);

  const hasAnyScore = allPlottedPts.length > 0;
  const minPlotY = padT;
  const maxPlotY = padT + plotH;

  return (
    <div className={styles.graphContainer}>
      {/* Quiet Best day/week label */}
      {bestPoint && bestPoint.score !== null && !isSparseOrFlat && (
        <div className="flex items-center justify-end mb-1">
          <span className="text-[11px] font-medium text-[var(--color-muted-foreground)] tabular-nums">
            {lang === "bn" ? `সেরা ${bestPoint.label}` : `Best ${bestPoint.label}`}
            {" · "}
            {lang === "bn" ? toBanglaDigits(bestPoint.score) : bestPoint.score}
          </span>
        </div>
      )}

      {!hasAnyScore ? (
        <div className="py-7 text-center text-[13px] text-[var(--color-muted-foreground)]">
          {lang === "bn"
            ? "ট্রেন্ড দেখতে কয়েকটি কাজ শেষ করুন"
            : "Complete a few tasks to see your trend"}
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${viewW} ${viewH}`}
            className={styles.graphSvg}
            role="img"
            aria-label={
              lang === "bn"
                ? "সামগ্রিক পারফরম্যান্স গ্রাফ"
                : "Overall performance trend graph"
            }
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveKey(null);
            }}
          >
            <defs>
              {/* Value-mapped vertical gradient: low = cool teal/blue, mid = green, high = warm amber/yellow */}
              <linearGradient
                id={`line-grad-${uid}`}
                gradientUnits="userSpaceOnUse"
                x1={0}
                y1={padT + plotH}
                x2={0}
                y2={padT}
              >
                <stop offset="0%" stopColor="#4A8FD9" />
                <stop offset="35%" stopColor="#4DBEA6" />
                <stop offset="62%" stopColor="#8CD97A" />
                <stop offset="100%" stopColor="#E8C547" />
              </linearGradient>
            </defs>

            {/* Clean Y axis labels (no noisy horizontal dashes, matching reference) */}
            {yTicks.map((tick) => {
              const y = padT + plotH - (tick / 100) * plotH;
              return (
                <text
                  key={tick}
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize={10}
                  fill="var(--color-muted-foreground)"
                  opacity={0.78}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {lang === "bn" ? toBanglaDigits(tick) : tick}
                </text>
              );
            })}

            {/* Faint vertical guide line through every point + readable X labels */}
            {allSlots.map((slot) => (
              <g key={`v-${slot.data.key}`}>
                <line
                  x1={slot.x}
                  x2={slot.x}
                  y1={padT}
                  y2={padT + plotH}
                  stroke="var(--color-border-subtle)"
                  strokeOpacity={0.55}
                  strokeWidth={1}
                />
                <text
                  x={slot.x}
                  y={viewH - 6}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={slot.data.isToday ? 600 : 400}
                  fill={
                    slot.data.isToday
                      ? "var(--color-foreground)"
                      : "var(--color-muted-foreground)"
                  }
                >
                  {slot.data.label}
                </text>
              </g>
            ))}

            {/* Smooth monotone Bézier curve — NO fill under curve, NO glow, NO shadow */}
            {plottedSegments.map((seg, idx) => {
              if (seg.length < 2) return null;
              const segScores = seg.map((p) => p.y);
              const segMinY = Math.max(minPlotY, Math.min(...segScores));
              const segMaxY = Math.min(maxPlotY, Math.max(...segScores));
              const d = buildMonotoneCubicPath(seg, segMinY, segMaxY);
              return (
                <path
                  key={`seg-${mode}-${idx}-${points[0]?.key ?? ""}`}
                  d={d}
                  fill="none"
                  stroke={`url(#line-grad-${uid})`}
                  strokeWidth={3.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray="1200"
                  className={styles.graphLinePath}
                  style={{ ["--path-length" as string]: 1200 }}
                />
              );
            })}

            {/* Clean ring markers on every real point (value-colored ring + surface center) */}
            {allPlottedPts.map((pt) => {
              const score = pt.data.score ?? 0;
              const ringColor = scoreToColor(score);
              const isBest = pt.data.isBest && !isSparseOrFlat;
              const isSelected = activeKey === pt.data.key;
              const ringR = isBest || isSelected ? 7.2 : 5.8;
              return (
                <g
                  key={`pt-${pt.data.key}`}
                  transform={`translate(${pt.x}, ${pt.y})`}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => setActiveKey(pt.data.key)}
                  onMouseLeave={() => setActiveKey(null)}
                  onClick={() =>
                    setActiveKey((prev) => (prev === pt.data.key ? null : pt.data.key))
                  }
                  role="button"
                  tabIndex={0}
                  aria-label={`${pt.data.tooltipTitle}: ${pt.data.score}/100`}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveKey((prev) => (prev === pt.data.key ? null : pt.data.key));
                    }
                  }}
                >
                  {/* Generous touch target */}
                  <circle r={18} fill="transparent" />
                  <circle
                    r={ringR}
                    fill="var(--color-surface)"
                    stroke={ringColor}
                    strokeWidth={2.6}
                  />
                </g>
              );
            })}
          </svg>

          {/* Small floating value bubble with soft fade */}
          {activeSlot && activeSlot.data.score !== null && (
            <div
              className={styles.graphTooltipBubble}
              style={{
                left: `${Math.min(86, Math.max(14, (activeSlot.x / viewW) * 100))}%`,
                top: `${Math.max(4, (activeSlot.y / viewH) * 100 - 24)}%`,
              }}
            >
              <span className="font-semibold text-[var(--color-foreground)]">
                {activeSlot.data.label}
              </span>
              <span className="mx-1 text-[var(--color-muted-foreground)]">·</span>
              <span className="font-semibold tabular-nums text-[var(--color-accent)]">
                {lang === "bn"
                  ? toBanglaDigits(activeSlot.data.score)
                  : activeSlot.data.score}
              </span>
            </div>
          )}

          {/* Honest hint for sparse or flat real data (no invented waves) */}
          {isSparseOrFlat && (
            <p className="mt-1.5 text-center text-[11.5px] text-[var(--color-muted-foreground)] m-0">
              {lang === "bn"
                ? "ট্রেন্ড দেখতে আরও কয়েকটি কাজ শেষ করুন"
                : "Complete a few tasks to see your trend"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
