"use client";

import { useId, useMemo, useState } from "react";
import { formatDurationMinutes } from "../../lib/performance/calculations";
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
 * Computes a monotone cubic Hermite spline (Fritsch-Carlson) SVG path
 * guaranteed never to overshoot below 0 or above 100.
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

  // Fritsch-Carlson monotonicity clamp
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

  const viewW = 600;
  const viewH = 220;
  const padL = 34;
  const padR = 20;
  const padT = 22;
  const padB = 38;
  const plotW = viewW - padL - padR;
  const plotH = viewH - padT - padB;

  const yTicks = [0, 25, 50, 75, 100];

  const { allSlots, plottedSegments, allPlottedPts } = useMemo(() => {
    const count = Math.max(1, points.length);
    const slots = points.map((pt, idx) => {
      const x = count === 1 ? padL + plotW / 2 : padL + (idx / (count - 1)) * plotW;
      const hasScore = pt.score !== null && !pt.isFuture;
      const clampedScore = hasScore ? Math.max(0, Math.min(100, pt.score!)) : 0;
      const y = padT + plotH - (clampedScore / 100) * plotH;
      return { x, y, hasScore, data: pt };
    });

    // Split into contiguous scored segments so future or empty days break cleanly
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

    return {
      allSlots: slots,
      plottedSegments: segments,
      allPlottedPts: slots.filter((s) => s.hasScore).map((s) => ({ x: s.x, y: s.y, data: s.data })),
    };
  }, [points, padL, padT, plotW, plotH]);

  const activePoint = useMemo(() => {
    if (!activeKey) return null;
    return points.find((p) => p.key === activeKey && p.score !== null && !p.isFuture) ?? null;
  }, [activeKey, points]);

  const hasAnyScore = allPlottedPts.length > 0;

  return (
    <div className={styles.graphContainer}>
      {/* Best day/week chip */}
      {bestPoint && bestPoint.score !== null && (
        <div className="flex items-center justify-end mb-2">
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold tabular-nums"
            style={{
              background: "color-mix(in srgb, var(--color-accent) 14%, transparent)",
              color: "var(--color-accent)",
            }}
          >
            {lang === "bn" ? `সেরা: ${bestPoint.label}` : `Best: ${bestPoint.label}`}
            {" · "}
            {lang === "bn" ? toBanglaDigits(bestPoint.score) : bestPoint.score}
          </span>
        </div>
      )}

      {!hasAnyScore ? (
        <div className="py-10 text-center text-[13px] text-[var(--color-muted-foreground)]">
          {lang === "bn"
            ? "এই সময়সীমায় দেখানোর মতো কোনো পারফরম্যান্স ডেটা নেই"
            : "No performance data recorded in this range yet"}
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
          >
            <defs>
              {/* Gradient stroke built strictly from theme tokens */}
              <linearGradient id={`line-grad-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="var(--color-accent)" />
                <stop offset="55%" stopColor="var(--color-purple-bright, var(--color-accent))" />
                <stop offset="100%" stopColor="var(--color-success)" />
              </linearGradient>

              <filter id={`glow-${uid}`} x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

              <filter id={`glow-best-${uid}`} x="-60%" y="-60%" width="220%" height="220%">
                <feGaussianBlur stdDeviation="6.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Soft y-axis ticks & faint horizontal guides */}
            {yTicks.map((tick) => {
              const y = padT + plotH - (tick / 100) * plotH;
              return (
                <g key={tick}>
                  <line
                    x1={padL}
                    x2={viewW - padR}
                    y1={y}
                    y2={y}
                    stroke="var(--color-border-subtle)"
                    strokeOpacity={0.5}
                    strokeDasharray="2 4"
                    strokeWidth={1}
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize={11}
                    fill="var(--color-muted-foreground)"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {lang === "bn" ? toBanglaDigits(tick) : tick}
                  </text>
                </g>
              );
            })}

            {/* Faint vertical guide lines per x-label */}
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
                  y={viewH - 18}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={slot.data.isToday || slot.data.isBest ? 700 : 500}
                  fill={
                    slot.data.isToday || slot.data.isBest
                      ? "var(--color-foreground)"
                      : "var(--color-muted-foreground)"
                  }
                >
                  {slot.data.label}
                </text>
                {mode === "weekly" && (
                  <text
                    x={slot.x}
                    y={viewH - 4}
                    textAnchor="middle"
                    fontSize={10}
                    fill="var(--color-muted-foreground)"
                    opacity={0.78}
                  >
                    {slot.data.shortLabel}
                  </text>
                )}
              </g>
            ))}

            {/* Smooth monotone Bézier curve segments */}
            {plottedSegments.map((seg, idx) => {
              if (seg.length < 2) return null;
              const d = buildMonotoneCubicPath(seg, padT, padT + plotH);
              return (
                <path
                  key={`seg-${mode}-${idx}`}
                  d={d}
                  fill="none"
                  stroke={`url(#line-grad-${uid})`}
                  strokeWidth={3.25}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray="1200"
                  className={styles.graphLinePath}
                  style={{ ["--path-length" as string]: 1200 }}
                />
              );
            })}

            {/* Glowing circular ring markers */}
            {allPlottedPts.map((pt) => {
              const isBest = pt.data.isBest;
              const isSelected = activeKey === pt.data.key;
              const ringR = isBest ? 9.5 : 8;
              const innerR = isBest ? 4.2 : 3.2;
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
                  {/* Touch target hit area */}
                  <circle r={20} fill="transparent" />
                  {/* Ambient halo */}
                  <circle
                    r={isBest || isSelected ? 14 : 11}
                    fill={isBest ? "var(--color-success)" : "var(--color-accent)"}
                    fillOpacity={isBest || isSelected ? 0.22 : 0.14}
                    filter={isBest ? `url(#glow-best-${uid})` : `url(#glow-${uid})`}
                  />
                  {/* Outer ring */}
                  <circle
                    r={ringR}
                    fill="var(--color-surface)"
                    stroke={isBest ? "var(--color-success)" : "var(--color-accent)"}
                    strokeWidth={2.75}
                  />
                  {/* Bright center */}
                  <circle
                    r={innerR}
                    fill={isBest ? "var(--color-success)" : "var(--color-foreground)"}
                  />
                </g>
              );
            })}
          </svg>

          {/* Interactive glass tooltip */}
          {activePoint && activePoint.score !== null && (
            <div
              className="mt-2 rounded-2xl px-3.5 py-2.5 text-[13px] flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
              style={{
                background: "var(--color-surface)",
                border: "1px solid var(--color-border-subtle)",
              }}
            >
              <div>
                <span className="font-semibold text-[var(--color-foreground)]">
                  {activePoint.tooltipTitle}
                </span>
                {mode === "monthly" && (
                  <span className="ml-2 text-[12px] text-[var(--color-muted-foreground)] font-mono">
                    {activePoint.tooltipRange}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[12px] font-mono tabular-nums text-[var(--color-muted-foreground)]">
                <span className="font-semibold text-[var(--color-accent)]">
                  {lang === "bn"
                    ? `স্কোর ${toBanglaDigits(activePoint.score)}`
                    : `Score ${activePoint.score}`}
                </span>
                <span>
                  {lang === "bn" ? "ফোকাস" : "Focus"}{" "}
                  {formatDurationMinutes(activePoint.focusMinutes, lang)}
                </span>
                <span>
                  {lang === "bn" ? "কাজ" : "Tasks"}{" "}
                  {lang === "bn"
                    ? `${toBanglaDigits(activePoint.tasksDone)}/${toBanglaDigits(activePoint.tasksTotal)}`
                    : `${activePoint.tasksDone}/${activePoint.tasksTotal}`}
                </span>
                <span>
                  {lang === "bn" ? "মিস" : "Missed"}{" "}
                  {lang === "bn"
                    ? toBanglaDigits(activePoint.tasksMissed)
                    : activePoint.tasksMissed}
                </span>
                <span>
                  {lang === "bn" ? "বিক্ষেপ" : "Distractions"}{" "}
                  {lang === "bn"
                    ? toBanglaDigits(activePoint.distractionsCount)
                    : activePoint.distractionsCount}
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
