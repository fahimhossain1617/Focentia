"use client";

import { useMemo } from "react";
import {
  renderEquationHtml,
  renderRichProseHtml,
} from "./typedPageRenderer";
import type { StudyTypedBlock } from "./types";

interface TypedPageSheetProps {
  blocks: StudyTypedBlock[];
  lang: "en" | "bn";
  /** "thumbnail" renders a compact miniature A4 page for the grid; "full" renders a crisp readable A4 notebook page. */
  variant?: "thumbnail" | "full";
}

/**
 * Clean A4 typeset notebook page rendered with locally bundled KaTeX & Bangla/Latin fonts.
 * Equations render as real typeset math with zero "$" delimiters visible anywhere.
 */
export default function TypedPageSheet({
  blocks,
  lang,
  variant = "full",
}: TypedPageSheetProps) {
  const isThumb = variant === "thumbnail";

  const renderedBlocks = useMemo(() => {
    return blocks.map((b) => {
      if (b.type === "equation") {
        return { ...b, html: renderEquationHtml(b.text || "") };
      }
      if (b.type === "heading" || b.type === "paragraph" || b.type === "bullet" || b.type === "numbered") {
        return { ...b, html: renderRichProseHtml(b.text || "") };
      }
      return { ...b, html: "" };
    });
  }, [blocks]);

  return (
    <div
      className={`w-full bg-white text-[#111827] select-text ${
        isThumb
          ? "h-full p-2.5 overflow-hidden text-[6.5px] leading-[1.45] pointer-events-none"
          : "min-h-full p-6 sm:p-10 rounded-lg shadow-sm border border-slate-200/80 text-[15px] sm:text-[16px] leading-[1.75]"
      }`}
      style={{
        fontFamily:
          '"Hind Siliguri", "Noto Sans Bengali", "Inter", system-ui, -apple-system, sans-serif',
      }}
    >
      <div className={isThumb ? "space-y-1" : "space-y-3"}>
        {renderedBlocks.map((b) => {
          if (b.type === "heading") {
            return (
              <h2
                key={b.id}
                className={
                  isThumb
                    ? "font-bold text-[7.5px] text-slate-900 border-b border-slate-200 pb-0.5"
                    : "font-bold text-lg sm:text-xl text-slate-900 border-b border-slate-200 pb-1.5"
                }
                dangerouslySetInnerHTML={{ __html: b.html }}
              />
            );
          }

          if (b.type === "bullet") {
            return (
              <div key={b.id} className="flex items-start gap-1.5">
                <span className="shrink-0 font-bold text-slate-700">•</span>
                <div
                  className="min-w-0 flex-1"
                  dangerouslySetInnerHTML={{ __html: b.html }}
                />
              </div>
            );
          }

          if (b.type === "numbered") {
            return (
              <div key={b.id} className="flex items-start gap-2">
                <span className="shrink-0 font-semibold text-slate-800">
                  {b.numberLabel || "1."}
                </span>
                <div
                  className="min-w-0 flex-1"
                  dangerouslySetInnerHTML={{ __html: b.html }}
                />
              </div>
            );
          }

          if (b.type === "equation") {
            return (
              <div
                key={b.id}
                className={
                  isThumb
                    ? "py-0.5 overflow-hidden text-center [&_.katex]:text-[6.5px]"
                    : "py-1.5 overflow-x-auto text-center [&_.katex-display]:my-0"
                }
                dangerouslySetInnerHTML={{ __html: b.html }}
              />
            );
          }

          if (b.type === "figure") {
            if (b.aiRedrawApproved && b.aiRedrawSvg) {
              return (
                <figure
                  key={b.id}
                  className={
                    isThumb
                      ? "my-1 p-1 border border-slate-200 rounded text-center"
                      : "my-3 p-3 border border-slate-200 rounded-xl bg-slate-50/50 text-center"
                  }
                >
                  <div
                    className={
                      isThumb
                        ? "[&_svg]:max-h-12 [&_svg]:mx-auto [&_svg]:w-auto"
                        : "[&_svg]:max-h-64 [&_svg]:mx-auto [&_svg]:max-w-full"
                    }
                    dangerouslySetInnerHTML={{ __html: b.aiRedrawSvg }}
                  />
                  {b.label && !isThumb && (
                    <figcaption className="mt-1.5 text-xs text-slate-500">
                      {b.label}
                    </figcaption>
                  )}
                </figure>
              );
            }
            if (b.croppedDataUrl) {
              return (
                <figure
                  key={b.id}
                  className={
                    isThumb
                      ? "my-1 text-center"
                      : "my-3 p-2.5 border border-slate-200 rounded-xl bg-slate-50/40 text-center"
                  }
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={b.croppedDataUrl}
                    alt={b.label || "Figure"}
                    className={
                      isThumb
                        ? "max-h-14 mx-auto object-contain rounded"
                        : "max-h-72 mx-auto object-contain rounded-lg"
                    }
                  />
                  {b.label && !isThumb && (
                    <figcaption className="mt-1.5 text-xs text-slate-500">
                      {b.label}
                    </figcaption>
                  )}
                </figure>
              );
            }
            return null;
          }

          if (b.type === "unreadable") {
            return (
              <div
                key={b.id}
                className={
                  isThumb
                    ? "text-[5.5px] italic text-slate-400"
                    : "inline-block px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200/80 text-xs italic text-amber-800"
                }
              >
                {lang === "bn"
                  ? `[অস্পষ্ট: ${b.text || "..."}]`
                  : `[Unreadable: ${b.text || "..."}]`}
              </div>
            );
          }

          return (
            <p
              key={b.id}
              className="m-0 break-words"
              dangerouslySetInnerHTML={{ __html: b.html }}
            />
          );
        })}
      </div>
    </div>
  );
}
