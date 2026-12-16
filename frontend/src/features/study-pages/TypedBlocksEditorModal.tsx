"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { requestDiagramRedraw } from "./studyPagesOcrClient";
import type { StudyTypedBlock, StudyTypedBlockType } from "./types";

interface TypedBlocksEditorModalProps {
  blocks: StudyTypedBlock[];
  userId?: string | null;
  lang: "en" | "bn";
  onSave: (updatedBlocks: StudyTypedBlock[]) => Promise<void> | void;
  onClose: () => void;
  onShowToast: (msg: string, type?: "success" | "error" | "info") => void;
}

const BLOCK_TYPE_OPTIONS: Array<{ value: StudyTypedBlockType; en: string; bn: string }> = [
  { value: "title", en: "Title", bn: "মূল শিরোনাম" },
  { value: "heading", en: "Heading", bn: "শিরোনাম" },
  { value: "subheading", en: "Sub-heading", bn: "উপ-শিরোনাম" },
  { value: "paragraph", en: "Paragraph", bn: "প্যারাগ্রাফ" },
  { value: "definition", en: "Definition", bn: "সংজ্ঞা" },
  { value: "example", en: "Example", bn: "উদাহরণ" },
  { value: "question", en: "Question", bn: "প্রশ্ন" },
  { value: "bullet", en: "Bullet", bn: "বুলেট" },
  { value: "numbered", en: "Numbered", bn: "নম্বর" },
  { value: "equation", en: "Equation (LaTeX)", bn: "সমীকরণ (LaTeX)" },
  { value: "note", en: "Note / Remark", bn: "নোট / মন্তব্য" },
  { value: "unreadable", en: "Unclear", bn: "অস্পষ্ট" },
];

export default function TypedBlocksEditorModal({
  blocks,
  userId,
  lang,
  onSave,
  onClose,
  onShowToast,
}: TypedBlocksEditorModalProps) {
  const isBn = lang === "bn";
  const [draft, setDraft] = useState<StudyTypedBlock[]>(() =>
    blocks.map((b) => ({ ...b }))
  );
  const [saving, setSaving] = useState(false);

  // Side-by-side AI figure redraw approval state (Part 8 item 7)
  const [redrawBusyId, setRedrawBusyId] = useState<string | null>(null);
  const [redrawReview, setRedrawReview] = useState<{
    blockId: string;
    originalUrl: string;
    svg: string;
  } | null>(null);

  const { triggerBack } = useSubViewBack({
    active: true,
    subViewName: "study-pages-edit-text",
    page: "pdf",
    onBack: onClose,
  });

  useSubViewBack({
    active: Boolean(redrawReview),
    subViewName: "study-pages-redraw-review",
    page: "pdf",
    onBack: () => setRedrawReview(null),
  });

  const updateBlock = (id: string, patch: Partial<StudyTypedBlock>) => {
    setDraft((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const removeBlock = (id: string) => {
    setDraft((prev) => prev.filter((b) => b.id !== id));
  };

  const addBlock = (type: StudyTypedBlockType = "paragraph") => {
    setDraft((prev) => [
      ...prev,
      {
        id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type,
        text: "",
        ...(type === "numbered" ? { numberLabel: "1." } : {}),
      },
    ]);
  };

  const handleRequestRedraw = async (block: StudyTypedBlock) => {
    if (!block.croppedDataUrl || redrawBusyId) return;
    setRedrawBusyId(block.id);
    try {
      const res = await requestDiagramRedraw({
        croppedDataUrl: block.croppedDataUrl,
        lang,
        userId,
      });
      setRedrawReview({
        blockId: block.id,
        originalUrl: block.croppedDataUrl,
        svg: res.svg,
      });
    } catch (err: unknown) {
      onShowToast(
        String((err as { message?: string })?.message || "") ||
          (isBn ? "চিত্র রিড্র করা যায়নি।" : "Could not redraw figure."),
        "error"
      );
    } finally {
      setRedrawBusyId(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[10003] flex flex-col bg-[#F3F7FC] dark:bg-[#0A0E1A] text-foreground"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? "টাইপড টেক্সট এডিট" : "Edit typed text"}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between gap-3 px-4 pb-3 border-b border-slate-200 dark:border-white/10 shrink-0"
        style={{ paddingTop: "var(--page-safe-top)" }}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={triggerBack}
            className="inline-flex items-center justify-center w-9 h-9 -ml-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            aria-label={isBn ? "ফিরে যান" : "Back"}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-base font-bold">
            {isBn ? "টেক্সট এডিট করুন" : "Edit text"}
          </h2>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          <span>{isBn ? "সেভ করুন" : "Save"}</span>
        </button>
      </div>

      {/* Block List */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 max-w-2xl w-full mx-auto pb-20">
        {draft.map((block) => (
          <div
            key={block.id}
            className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              {block.type === "figure" ? (
                <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  {isBn ? "চিত্র / ডায়াগ্রাম" : "Figure"}
                </span>
              ) : (
                <select
                  value={block.type}
                  onChange={(e) =>
                    updateBlock(block.id, { type: e.target.value as StudyTypedBlockType })
                  }
                  className="text-xs font-semibold bg-slate-100 dark:bg-white/10 text-foreground rounded-lg px-2.5 py-1.5 border-0 outline-none cursor-pointer"
                >
                  {BLOCK_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {isBn ? opt.bn : opt.en}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => removeBlock(block.id)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                aria-label="Delete block"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            {block.type === "figure" ? (
              <div className="space-y-2.5">
                {block.aiRedrawApproved && block.aiRedrawSvg ? (
                  <div
                    className="p-2 rounded-xl bg-white border border-slate-200 [&_svg]:max-h-40 [&_svg]:mx-auto"
                    dangerouslySetInnerHTML={{ __html: block.aiRedrawSvg }}
                  />
                ) : block.croppedDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={block.croppedDataUrl}
                    alt={block.label || "Figure"}
                    className="max-h-44 mx-auto rounded-xl border border-slate-200 dark:border-white/10 object-contain bg-white"
                  />
                ) : null}

                <input
                  type="text"
                  value={block.label || ""}
                  onChange={(e) => updateBlock(block.id, { label: e.target.value })}
                  placeholder={isBn ? "চিত্রের ক্যাপশন (ঐচ্ছিক)" : "Figure caption (optional)"}
                  className="input-field w-full text-xs py-2 px-3 rounded-xl"
                />

                {block.croppedDataUrl && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={redrawBusyId === block.id}
                      onClick={() => handleRequestRedraw(block)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 hover:bg-indigo-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      {redrawBusyId === block.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isBn ? "AI দিয়ে চিত্র রিড্র করুন" : "Redraw figure with AI"}
                      </span>
                    </button>

                    {block.aiRedrawApproved && (
                      <button
                        type="button"
                        onClick={() =>
                          updateBlock(block.id, { aiRedrawApproved: false })
                        }
                        className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        {isBn ? "আসল চিত্র ব্যবহার করুন" : "Use original figure"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {block.type === "numbered" && (
                  <input
                    type="text"
                    value={block.numberLabel || ""}
                    onChange={(e) => updateBlock(block.id, { numberLabel: e.target.value })}
                    placeholder="1."
                    className="input-field w-24 text-xs py-1.5 px-2.5 rounded-lg"
                  />
                )}
                <textarea
                  rows={block.type === "equation" ? 2 : 3}
                  value={block.text || ""}
                  onChange={(e) => updateBlock(block.id, { text: e.target.value })}
                  placeholder={
                    block.type === "equation"
                      ? "\\frac{dy}{dx} = ..."
                      : isBn
                      ? "এখানে লিখুন..."
                      : "Enter text..."
                  }
                  className={`input-field w-full text-sm py-2 px-3 rounded-xl resize-y ${
                    block.type === "equation" ? "font-mono text-xs" : ""
                  }`}
                />
              </div>
            )}
          </div>
        ))}

        {/* Add block row */}
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => addBlock("paragraph")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isBn ? "টেক্সট যোগ করুন" : "Add text"}</span>
          </button>
          <button
            type="button"
            onClick={() => addBlock("equation")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isBn ? "সমীকরণ যোগ করুন" : "Add equation"}</span>
          </button>
        </div>
      </div>

      {/* ── SIDE-BY-SIDE AI FIGURE REDRAW APPROVAL MODAL ──────────────────── */}
      {redrawReview && (
        <div
          className="fixed inset-0 z-[10004] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
          style={{ paddingTop: "var(--page-safe-top)" }}
          onClick={() => setRedrawReview(null)}
        >
          <div
            className="w-full max-w-lg rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-5 space-y-4 max-h-[88vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">
                {isBn ? "আসল ও AI চিত্র মিলিয়ে দেখুন" : "Compare original & AI redraw"}
              </h3>
              <button
                type="button"
                onClick={() => setRedrawReview(null)}
                className="p-1.5 rounded-lg text-muted-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {isBn
                  ? "সতর্কতা: AI রিড্র করা চিত্রে কোণ (angle) ও লেবেল ভুল হতে পারে। ভালো করে মিলিয়ে দেখে অনুমোদন দিন।"
                  : "Warning: angles and labels can be wrong in AI redraws. Check carefully before approving."}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-muted-foreground text-center">
                  {isBn ? "আসল" : "Original"}
                </p>
                <div className="p-2 rounded-xl bg-white border border-slate-200 flex items-center justify-center min-h-[140px]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={redrawReview.originalUrl}
                    alt="Original"
                    className="max-h-40 object-contain"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-muted-foreground text-center">
                  {isBn ? "AI রিড্র" : "AI Redraw"}
                </p>
                <div
                  className="p-2 rounded-xl bg-white border border-slate-200 flex items-center justify-center min-h-[140px] [&_svg]:max-h-40 [&_svg]:max-w-full"
                  dangerouslySetInnerHTML={{ __html: redrawReview.svg }}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRedrawReview(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                {isBn ? "আসল রাখুন" : "Keep original"}
              </button>
              <button
                type="button"
                onClick={() => {
                  updateBlock(redrawReview.blockId, {
                    aiRedrawSvg: redrawReview.svg,
                    aiRedrawApproved: true,
                  });
                  setRedrawReview(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white cursor-pointer"
              >
                {isBn ? "অনুমোদন করুন" : "Approve"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
