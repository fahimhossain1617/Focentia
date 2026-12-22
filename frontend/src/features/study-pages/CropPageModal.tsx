"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RotateCcw, X } from "lucide-react";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import {
  applyCropHandleDrag,
  clampCropRect,
  FULL_CROP_RECT,
  type CropHandle,
} from "./cropMath";
import type { StudyDiagramBox } from "./types";

interface CropPageModalProps {
  imageUrl: string;
  rotation: 0 | 90 | 180 | 270;
  initialCrop?: StudyDiagramBox;
  lang: "en" | "bn";
  isBusy?: boolean;
  onApply: (cropRect: StudyDiagramBox) => void;
  onReset: () => void;
  onCancel: () => void;
}

/**
 * Full-screen interactive modal crop editor:
 * Shows the whole page image with a draggable crop frame, 4 corner + 4 edge handles,
 * dimmed outside mask, rule-of-thirds grid lines, and Reset / Cancel / Apply controls.
 */
export default function CropPageModal({
  imageUrl,
  rotation,
  initialCrop,
  lang,
  isBusy = false,
  onApply,
  onReset,
  onCancel,
}: CropPageModalProps) {
  const isBn = lang === "bn";
  const [box, setBox] = useState<StudyDiagramBox>(() =>
    clampCropRect(initialCrop || { x: 0.04, y: 0.04, width: 0.92, height: 0.92 })
  );

  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    handle: CropHandle;
    startClientX: number;
    startClientY: number;
    startBox: StudyDiagramBox;
    stageWidth: number;
    stageHeight: number;
  } | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.ffFullscreenReader = "true";
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      delete document.documentElement.dataset.ffFullscreenReader;
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useSubViewBack({
    active: true,
    subViewName: "study-pages-crop-editor",
    page: "pdf",
    onBack: onCancel,
  });

  const beginDrag = (e: React.PointerEvent, handle: CropHandle) => {
    e.preventDefault();
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startBox: box,
      stageWidth: rect.width,
      stageHeight: rect.height,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.preventDefault();
    const dx = (e.clientX - drag.startClientX) / drag.stageWidth;
    const dy = (e.clientY - drag.startClientY) / drag.stageHeight;
    setBox(applyCropHandleDrag(drag.startBox, drag.handle, dx, dy));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[10004] flex flex-col bg-[#0A0E1A] text-[#F5F7FA] select-none"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? "পৃষ্ঠা ক্রপ করুন" : "Crop page"}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 pb-3 shrink-0"
        style={{ paddingTop: "var(--page-safe-top)" }}
      >
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center justify-center w-9 h-9 rounded-full text-[#94A3B8] hover:bg-white/10 cursor-pointer"
          aria-label={isBn ? "বাতিল" : "Cancel"}
        >
          <X className="w-5 h-5" />
        </button>

        <h2 className="text-sm font-semibold tracking-tight">
          {isBn ? "পৃষ্ঠা ক্রপ করুন" : "Crop page"}
        </h2>

        <button
          type="button"
          onClick={() => setBox(FULL_CROP_RECT)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[#94A3B8] hover:bg-white/10 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{isBn ? "রিসেট" : "Reset"}</span>
        </button>
      </div>

      {/* Interactive Crop Stage */}
      <div
        className="flex-1 flex items-center justify-center p-5 overflow-hidden touch-none"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          ref={stageRef}
          className="relative inline-flex max-w-full max-h-full items-center justify-center"
        >
          {/* Whole Page Image */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl}
            alt="Crop preview"
            draggable={false}
            className="block max-w-full max-h-[68vh] object-contain pointer-events-none rounded-sm"
            style={{
              transform: rotation ? `rotate(${rotation}deg)` : undefined,
            }}
          />

          {/* Dimmed Outside Mask (4 quadrants around crop frame) */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 bg-black/60 pointer-events-none"
            style={{ height: `${box.y * 100}%` }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 bg-black/60 pointer-events-none"
            style={{ height: `${Math.max(0, (1 - box.y - box.height) * 100)}%` }}
          />
          <div
            aria-hidden="true"
            className="absolute left-0 bg-black/60 pointer-events-none"
            style={{
              top: `${box.y * 100}%`,
              height: `${box.height * 100}%`,
              width: `${box.x * 100}%`,
            }}
          />
          <div
            aria-hidden="true"
            className="absolute right-0 bg-black/60 pointer-events-none"
            style={{
              top: `${box.y * 100}%`,
              height: `${box.height * 100}%`,
              width: `${Math.max(0, (1 - box.x - box.width) * 100)}%`,
            }}
          />

          {/* Draggable Crop Frame */}
          <div
            onPointerDown={(e) => beginDrag(e, "move")}
            className="absolute border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)] cursor-move touch-none"
            style={{
              left: `${box.x * 100}%`,
              top: `${box.y * 100}%`,
              width: `${box.width * 100}%`,
              height: `${box.height * 100}%`,
            }}
          >
            {/* Rule-of-thirds grid lines */}
            <div className="absolute inset-0 pointer-events-none">
              <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/35" />
              <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/35" />
              <div className="absolute top-1/3 left-0 right-0 h-px bg-white/35" />
              <div className="absolute top-2/3 left-0 right-0 h-px bg-white/35" />
            </div>

            {/* 4 Corner Handles (large 32px touch targets with crisp L-brackets) */}
            <div
              onPointerDown={(e) => beginDrag(e, "nw")}
              className="absolute -top-3.5 -left-3.5 w-8 h-8 flex items-center justify-center cursor-nwse-resize touch-none"
            >
              <span className="w-4 h-4 border-t-[3px] border-l-[3px] border-[#8AAEE0] rounded-tl-[2px]" />
            </div>
            <div
              onPointerDown={(e) => beginDrag(e, "ne")}
              className="absolute -top-3.5 -right-3.5 w-8 h-8 flex items-center justify-center cursor-nesw-resize touch-none"
            >
              <span className="w-4 h-4 border-t-[3px] border-r-[3px] border-[#8AAEE0] rounded-tr-[2px]" />
            </div>
            <div
              onPointerDown={(e) => beginDrag(e, "sw")}
              className="absolute -bottom-3.5 -left-3.5 w-8 h-8 flex items-center justify-center cursor-nesw-resize touch-none"
            >
              <span className="w-4 h-4 border-b-[3px] border-l-[3px] border-[#8AAEE0] rounded-bl-[2px]" />
            </div>
            <div
              onPointerDown={(e) => beginDrag(e, "se")}
              className="absolute -bottom-3.5 -right-3.5 w-8 h-8 flex items-center justify-center cursor-nwse-resize touch-none"
            >
              <span className="w-4 h-4 border-b-[3px] border-r-[3px] border-[#8AAEE0] rounded-br-[2px]" />
            </div>

            {/* 4 Edge Handles */}
            <div
              onPointerDown={(e) => beginDrag(e, "n")}
              className="absolute -top-3 left-1/2 -translate-x-1/2 w-10 h-6 flex items-center justify-center cursor-ns-resize touch-none"
            >
              <span className="w-6 h-1 rounded-full bg-white/95" />
            </div>
            <div
              onPointerDown={(e) => beginDrag(e, "s")}
              className="absolute -bottom-3 left-1/2 -translate-x-1/2 w-10 h-6 flex items-center justify-center cursor-ns-resize touch-none"
            >
              <span className="w-6 h-1 rounded-full bg-white/95" />
            </div>
            <div
              onPointerDown={(e) => beginDrag(e, "w")}
              className="absolute -left-3 top-1/2 -translate-y-1/2 w-6 h-10 flex items-center justify-center cursor-ew-resize touch-none"
            >
              <span className="w-1 h-6 rounded-full bg-white/95" />
            </div>
            <div
              onPointerDown={(e) => beginDrag(e, "e")}
              className="absolute -right-3 top-1/2 -translate-y-1/2 w-6 h-10 flex items-center justify-center cursor-ew-resize touch-none"
            >
              <span className="w-1 h-6 rounded-full bg-white/95" />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Action Bar: Reset / Cancel / Apply */}
      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] border-t border-[#1F2937] shrink-0">
        <button
          type="button"
          disabled={isBusy}
          onClick={onReset}
          className="h-11 px-4 rounded-xl text-xs font-semibold text-[#94A3B8] hover:bg-white/10 disabled:opacity-40 cursor-pointer"
        >
          {isBn ? "আসল মাপ" : "Reset"}
        </button>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="h-11 px-4 rounded-xl text-xs font-semibold border border-[#1F2937] text-[#F5F7FA] hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            {isBn ? "বাতিল" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onApply(clampCropRect(box))}
            className="h-11 px-6 rounded-xl text-xs font-bold bg-[#3A67B0] hover:bg-[#335C9E] text-white disabled:opacity-50 cursor-pointer"
          >
            {isBn ? "প্রয়োগ করুন" : "Apply"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
