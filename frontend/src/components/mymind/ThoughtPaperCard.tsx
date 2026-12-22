"use client";

import { useId } from "react";
import { Brain, Lightbulb, PenLine, Calendar, Trash2 } from "lucide-react";
import { MindItem } from "../../types";
import { useTranslation } from "../../hooks/useTranslation";
import { getThoughtDisplayData } from "../../utils/mindUtils";

interface ThoughtPaperCardProps {
  item: MindItem;
  index: number;
  onOpenDetail: () => void;
  onDelete?: (id: string) => void;
}

export default function ThoughtPaperCard({
  item,
  index,
  onOpenDetail,
  onDelete,
}: ThoughtPaperCardProps) {
  const { t, lang } = useTranslation();
  const rawId = useId();
  const filterId = `fold_${rawId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

  const displayData = getThoughtDisplayData(item, t, lang);
  const { accent } = displayData;

  // Subtle paper variation based on index
  const isAltPaper = index % 2 === 1;
  const hasTab = index % 2 === 1;
  const hasBottomCurl = index % 4 === 2;

  // Icon selection
  const CategoryIcon =
    displayData.categoryType === "problem_solver"
      ? Brain
      : displayData.categoryType === "idea_capture"
      ? Lightbulb
      : PenLine;

  return (
    <article
      onClick={onOpenDetail}
      className={`relative flex flex-col justify-start rounded-2xl border cursor-pointer select-none text-left overflow-hidden h-[200px] sm:h-[240px] ${
        isAltPaper
          ? "bg-[var(--surface-muted)] border-[var(--border)]"
          : "bg-[var(--surface)] border-[var(--border)]"
      }`}
      style={{
        boxShadow: "none",
      }}
    >
      {/* ── Top-Right Folded Page Corner (Pure Vector SVG) ── */}
      <svg
        className="absolute top-0 right-0 w-6 h-6 sm:w-8 sm:h-8 pointer-events-none z-10"
        viewBox="0 0 32 32"
        aria-hidden="true"
      >
        <defs>
          <filter id={filterId} x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow dx="-1.5" dy="1.5" stdDeviation="1.5" floodColor="#000000" floodOpacity="0.45" />
          </filter>
        </defs>
        {/* Notch cutout that blends into page background */}
        <polygon points="0,0 32,0 32,32" fill="var(--background)" />
        {/* Folded paper flap */}
        <polygon
          points="0,0 0,32 32,32"
          fill={accent.foldFill}
          filter={`url(#${filterId})`}
          opacity="0.95"
        />
        {/* Crease line */}
        <line x1="0" y1="0" x2="32" y2="32" stroke="rgba(255,255,255,0.22)" strokeWidth="0.8" />
      </svg>

      {/* ── Notebook Right-Edge Bookmark Tab (Subtle Accent Variety) ── */}
      {hasTab && (
        <div
          className={`absolute right-0 top-12 w-1.5 h-6 rounded-l-xs ${accent.tabClass} pointer-events-none z-0`}
          aria-hidden="true"
        />
      )}

      {/* ── Bottom-Left Subtle Paper Curl (Subtle Accent Variety) ── */}
      {hasBottomCurl && (
        <div
          className="absolute bottom-0 left-0 w-3.5 h-3.5 pointer-events-none opacity-20 z-0"
          style={{
            clipPath: "polygon(0 0, 0 100%, 100% 100%)",
            backgroundColor: accent.dotColor,
          }}
          aria-hidden="true"
        />
      )}

      {/* ── Card Content Container ── */}
      <div className="flex flex-col h-full p-3 sm:p-5 relative z-0">
        {/* Category Icon and Label (with right padding to clear fold) */}
        <div className="flex items-center gap-1.5 pr-5 sm:pr-7">
          <div className={`flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold tracking-wide ${accent.labelClass}`}>
            <CategoryIcon size={13} className="shrink-0" />
            <span className="truncate">{displayData.categoryLabel}</span>
          </div>
        </div>

        {/* Single Clean Thought Text (no duplicate title, preserving second-line font color) */}
        <p className="text-xs sm:text-[13.5px] text-[var(--text-muted)] leading-relaxed line-clamp-5 sm:line-clamp-6 font-normal mt-2 sm:mt-2.5 whitespace-pre-line break-words">
          {displayData.preview || displayData.title}
        </p>

        {/* Creation Date at Bottom Left + Subtle Delete at Bottom Right */}
        <div className="mt-auto pt-1 flex items-center justify-between gap-2 select-none">
          <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-medium text-[var(--text-muted)] opacity-75 min-w-0">
            <Calendar size={11} className="shrink-0 opacity-80" />
            <span className="truncate">{displayData.formattedDate}</span>
          </div>
          {onDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(item.id);
              }}
              aria-label={lang === "bn" ? "চিন্তা মুছুন" : "Delete thought"}
              title={lang === "bn" ? "চিন্তা মুছুন" : "Delete thought"}
              className="w-10 h-10 -mr-2.5 -my-2 flex items-center justify-center rounded-full text-[var(--text-muted)] opacity-60 hover:opacity-100 hover:text-[var(--danger)] transition-colors cursor-pointer shrink-0"
            >
              <Trash2 size={16} strokeWidth={1.9} />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
