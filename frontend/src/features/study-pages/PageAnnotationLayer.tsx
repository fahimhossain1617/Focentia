"use client";

import { useRef, useState } from "react";
import type { PageAnnotation, PageAnnotationPoint } from "./types";

export type ActiveAnnotateTool =
  | "highlighter"
  | "pen"
  | "underline"
  | "eraser"
  | "text";

interface PageAnnotationLayerProps {
  annotations: PageAnnotation[];
  interactive: boolean;
  activeTool: ActiveAnnotateTool;
  color: string;
  lang: "en" | "bn";
  onChange: (next: PageAnnotation[]) => void;
}

function makeAnnId(): string {
  return `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function distToSegment(
  p: PageAnnotationPoint,
  a: PageAnnotationPoint,
  b: PageAnnotationPoint
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function hitTestAnnotation(ann: PageAnnotation, pt: PageAnnotationPoint): boolean {
  if (ann.tool === "text") {
    const ax = ann.x ?? 0;
    const ay = ann.y ?? 0;
    return pt.x >= ax - 0.02 && pt.x <= ax + 0.3 && pt.y >= ay - 0.02 && pt.y <= ay + 0.08;
  }
  const pts = ann.points || [];
  const threshold = ann.tool === "highlighter" ? 0.032 : 0.022;
  for (let i = 1; i < pts.length; i++) {
    if (distToSegment(pt, pts[i - 1], pts[i]) <= threshold) return true;
  }
  return false;
}

/**
 * Resolution-independent SVG + text-note overlay in normalized 0..1 coordinates.
 * Renders cleanly over both A4 typed pages and scanned/original images,
 * and serializes directly to IndexedDB and exported PDFs.
 */
export default function PageAnnotationLayer({
  annotations,
  interactive,
  activeTool,
  color,
  lang,
  onChange,
}: PageAnnotationLayerProps) {
  const isBn = lang === "bn";
  const layerRef = useRef<HTMLDivElement>(null);
  const [draftPoints, setDraftPoints] = useState<PageAnnotationPoint[] | null>(null);
  const [pendingTextPos, setPendingTextPos] = useState<PageAnnotationPoint | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const isDrawingRef = useRef(false);

  const toNormalized = (e: React.PointerEvent): PageAnnotationPoint => {
    const rect = layerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0.5, y: 0.5 };
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const eraseAt = (pt: PageAnnotationPoint) => {
    const filtered = annotations.filter((ann) => !hitTestAnnotation(ann, pt));
    if (filtered.length !== annotations.length) {
      onChange(filtered);
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!interactive) return;
    // Let text input clicks pass through
    if ((e.target as HTMLElement)?.closest("[data-ann-text-editor]")) return;

    e.stopPropagation();
    const pt = toNormalized(e);

    if (activeTool === "text") {
      setPendingTextPos(pt);
      setTextDraft("");
      return;
    }

    if (activeTool === "eraser") {
      isDrawingRef.current = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      eraseAt(pt);
      return;
    }

    isDrawingRef.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDraftPoints([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!interactive || !isDrawingRef.current) return;
    e.stopPropagation();
    const pt = toNormalized(e);

    if (activeTool === "eraser") {
      eraseAt(pt);
      return;
    }

    setDraftPoints((prev) => {
      if (!prev || prev.length === 0) return [pt];
      if (activeTool === "underline") {
        // Straight line (snap cleanly to horizontal when nearly flat)
        const start = prev[0];
        const snappedY = Math.abs(pt.y - start.y) < 0.018 ? start.y : pt.y;
        return [start, { x: pt.x, y: snappedY }];
      }
      const last = prev[prev.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) < 0.003) return prev;
      return [...prev, pt];
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!interactive || !isDrawingRef.current) return;
    e.stopPropagation();
    isDrawingRef.current = false;

    if (activeTool !== "eraser" && draftPoints && draftPoints.length >= 2) {
      const nextAnn: PageAnnotation = {
        id: makeAnnId(),
        tool: activeTool === "text" ? "pen" : activeTool,
        color,
        width:
          activeTool === "highlighter"
            ? 0.024
            : activeTool === "underline"
            ? 0.0045
            : 0.004,
        opacity: activeTool === "highlighter" ? 0.36 : 0.95,
        points: draftPoints,
        createdAt: new Date().toISOString(),
      };
      onChange([...annotations, nextAnn]);
    }
    setDraftPoints(null);
  };

  const commitTextNote = () => {
    if (!pendingTextPos) return;
    const trimmed = textDraft.trim();
    if (trimmed) {
      const nextAnn: PageAnnotation = {
        id: makeAnnId(),
        tool: "text",
        color,
        width: 0.004,
        opacity: 1,
        x: Math.min(0.72, pendingTextPos.x),
        y: Math.min(0.92, pendingTextPos.y),
        text: trimmed,
        createdAt: new Date().toISOString(),
      };
      onChange([...annotations, nextAnn]);
    }
    setPendingTextPos(null);
    setTextDraft("");
  };

  return (
    <div
      ref={layerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`absolute inset-0 z-10 ${
        interactive
          ? activeTool === "text"
            ? "cursor-text touch-none"
            : activeTool === "eraser"
            ? "cursor-cell touch-none"
            : "cursor-crosshair touch-none"
          : "pointer-events-none"
      }`}
    >
      {/* Vector strokes (highlighter, pen, underline) */}
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className="w-full h-full pointer-events-none"
      >
        {annotations.map((ann) => {
          if (ann.tool === "text" || !ann.points || ann.points.length < 2) return null;
          const pts = ann.points
            .map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
            .join(" ");
          return (
            <polyline
              key={ann.id}
              points={pts}
              fill="none"
              stroke={ann.color}
              strokeWidth={Math.max(2, (ann.width || 0.004) * 1000)}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={ann.opacity ?? 1}
              style={
                ann.tool === "highlighter"
                  ? { mixBlendMode: "multiply" }
                  : undefined
              }
            />
          );
        })}

        {draftPoints && draftPoints.length >= 2 && (
          <polyline
            points={draftPoints
              .map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
              .join(" ")}
            fill="none"
            stroke={color}
            strokeWidth={
              activeTool === "highlighter"
                ? 24
                : activeTool === "underline"
                ? 4.5
                : 4
            }
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={activeTool === "highlighter" ? 0.36 : 0.95}
            style={
              activeTool === "highlighter"
                ? { mixBlendMode: "multiply" }
                : undefined
            }
          />
        )}
      </svg>

      {/* Saved text notes */}
      {annotations
        .filter((a) => a.tool === "text" && a.text)
        .map((ann) => (
          <div
            key={ann.id}
            style={{
              left: `${(ann.x ?? 0.1) * 100}%`,
              top: `${(ann.y ?? 0.1) * 100}%`,
              borderColor: ann.color || "#2563EB",
              color: ann.color || "#1E293B",
            }}
            className="absolute max-w-[65%] px-2 py-1 rounded-lg bg-amber-50/95 border text-xs font-semibold shadow-xs pointer-events-none whitespace-pre-wrap break-words"
          >
            {ann.text}
          </div>
        ))}

      {/* Inline floating text-note input when placing a new note */}
      {pendingTextPos && (
        <div
          data-ann-text-editor
          style={{
            left: `${Math.min(62, pendingTextPos.x * 100)}%`,
            top: `${Math.min(82, pendingTextPos.y * 100)}%`,
          }}
          className="absolute z-20 w-48 p-2 rounded-xl bg-[var(--surface)] border border-[var(--secondary)] shadow-lg space-y-1.5"
        >
          <input
            type="text"
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitTextNote();
              if (e.key === "Escape") setPendingTextPos(null);
            }}
            placeholder={isBn ? "নোট লিখুন..." : "Type a note..."}
            autoFocus
            className="w-full text-xs px-2 py-1.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] outline-none focus:border-[var(--secondary)]"
          />
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setPendingTextPos(null)}
              className="px-2 py-1 rounded-md text-[11px] text-[var(--text-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
            >
              {isBn ? "বাতিল" : "Cancel"}
            </button>
            <button
              type="button"
              onClick={commitTextNote}
              className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] cursor-pointer"
            >
              {isBn ? "যোগ" : "Add"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
