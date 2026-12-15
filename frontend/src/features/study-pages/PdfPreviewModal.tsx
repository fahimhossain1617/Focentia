"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Share2,
  X,
} from "lucide-react";
import { isNativePlatform } from "../../lib/backendUrl";
import {
  downloadGeneratedStudyPdf,
  formatPdfBytes,
  generateStudyPdf,
  shareGeneratedStudyPdf,
  type GeneratedStudyPdf,
  type StudyPdfMode,
} from "./studyPagesPdf";
import type { StudyPageRecord } from "./types";

interface PdfPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  noteTitle: string;
  allPages: StudyPageRecord[];
  selectedPageIds: string[];
  lang: "en" | "bn";
}

export default function PdfPreviewModal({
  isOpen,
  onClose,
  noteTitle,
  allPages,
  selectedPageIds,
  lang,
}: PdfPreviewModalProps) {
  const isBn = lang === "bn";
  const isNative = isNativePlatform();

  const [scope, setScope] = useState<"all" | "selected">(
    selectedPageIds.length > 0 ? "selected" : "all"
  );
  const [mode, setMode] = useState<StudyPdfMode>("images");
  const [generated, setGenerated] = useState<GeneratedStudyPdf | null>(null);
  const [fileName, setFileName] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const targetPages = useMemo(() => {
    if (scope === "selected" && selectedPageIds.length > 0) {
      const selectedSet = new Set(selectedPageIds);
      return allPages.filter((p) => selectedSet.has(p.id));
    }
    return allPages;
  }, [allPages, scope, selectedPageIds]);

  const hasTypedText = useMemo(
    () => targetPages.some((p) => Boolean(p.typedText?.trim())),
    [targetPages]
  );

  // Thumbnail URLs for clean visual preview inside modal
  const thumbUrls = useMemo(() => {
    if (!isOpen) return [];
    return targetPages.slice(0, 6).map((p) => ({
      id: p.id,
      pageNum: p.pageOrder + 1,
      rotation: p.rotation,
      url: URL.createObjectURL(p.imageBlob),
    }));
  }, [isOpen, targetPages]);

  useEffect(() => {
    return () => {
      thumbUrls.forEach((t) => URL.revokeObjectURL(t.url));
    };
  }, [thumbUrls]);

  // Reset scope when modal opens
  useEffect(() => {
    if (isOpen) {
      setScope(selectedPageIds.length > 0 ? "selected" : "all");
      setMode("images");
      setSavedNotice(false);
      setErrorMsg(null);
      setInfoMsg(null);
    }
  }, [isOpen, selectedPageIds.length]);

  // Generate PDF automatically when open or when scope/mode changes
  useEffect(() => {
    if (!isOpen || targetPages.length === 0) return;

    let cancelled = false;
    let createdObjectUrl: string | undefined;

    const run = async () => {
      setIsGenerating(true);
      setErrorMsg(null);
      setInfoMsg(null);
      setSavedNotice(false);
      try {
        const res = await generateStudyPdf({
          noteTitle,
          pages: targetPages,
          mode,
          lang,
        });
        if (cancelled) {
          if (res.objectUrl) URL.revokeObjectURL(res.objectUrl);
          return;
        }
        createdObjectUrl = res.objectUrl;
        setGenerated((prev) => {
          if (prev?.objectUrl && prev.objectUrl !== res.objectUrl) {
            URL.revokeObjectURL(prev.objectUrl);
          }
          return res;
        });
        setFileName(res.suggestedFileName);
      } catch (err: unknown) {
        if (!cancelled) {
          setErrorMsg(
            String((err as { message?: string })?.message || "") ||
              (isBn ? "PDF তৈরি করা যায়নি। আবার চেষ্টা করুন।" : "Could not make PDF. Please try again.")
          );
        }
      } finally {
        if (!cancelled) setIsGenerating(false);
      }
    };

    run();

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [isOpen, noteTitle, targetPages, mode, lang, isBn]);

  if (!isOpen || typeof document === "undefined") return null;

  const handleShare = async () => {
    if (!generated || isSharing) return;
    setIsSharing(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await shareGeneratedStudyPdf(generated, fileName || generated.suggestedFileName, lang);
      if (res.cancelled) {
        // Handle cancel quietly without losing the PDF
        return;
      }
      if (res.unsupported) {
        setInfoMsg(
          isBn
            ? "এই ব্রাউজারে সরাসরি ফাইল শেয়ার সাপোর্ট করে না। নিচের ডাউনলোড বাটন ব্যবহার করুন।"
            : "This browser does not support direct file sharing. Use Download instead."
        );
        return;
      }
      if (res.error) {
        setErrorMsg(res.error);
      }
    } finally {
      setIsSharing(false);
    }
  };

  const handleDownload = async () => {
    if (!generated || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setSavedNotice(false);
    try {
      const res = await downloadGeneratedStudyPdf(
        generated,
        fileName || generated.suggestedFileName
      );
      if (res.cancelled) {
        // Handle cancel quietly without losing the PDF
        return;
      }
      if (res.saved) {
        setSavedNotice(true);
      } else if (res.error) {
        setErrorMsg(res.error);
      }
    } finally {
      setIsSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs"
      style={{ paddingTop: "var(--page-safe-top)" }}
      onClick={onClose}
    >
      <div
        className="relative w-full sm:max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-foreground overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-white/10 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-foreground truncate">
              {isBn ? "PDF প্রিভিউ" : "PDF Preview"}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {isBn
                ? "আপনি চাইলে শেয়ার বা ডাউনলোড করতে পারেন — নিজে থেকে কিছু শেয়ার হবে না"
                : "Nothing is shared or saved automatically — you choose"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? "বন্ধ করুন" : "Close"}
            className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Scope selector (only if user has selected some pages) */}
          {selectedPageIds.length > 0 && (
            <div className="flex gap-2 p-1 rounded-xl bg-slate-100 dark:bg-white/5">
              <button
                type="button"
                onClick={() => setScope("selected")}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  scope === "selected"
                    ? "bg-white dark:bg-[#1e293b] text-foreground shadow-xs"
                    : "text-muted-foreground"
                }`}
              >
                {isBn
                  ? `বাছাই করা (${selectedPageIds.length}টি)`
                  : `Selected (${selectedPageIds.length})`}
              </button>
              <button
                type="button"
                onClick={() => setScope("all")}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  scope === "all"
                    ? "bg-white dark:bg-[#1e293b] text-foreground shadow-xs"
                    : "text-muted-foreground"
                }`}
              >
                {isBn ? `সব পৃষ্ঠা (${allPages.length}টি)` : `All Pages (${allPages.length})`}
              </button>
            </div>
          )}

          {/* Content mode selector (Original Scans/Photos vs Typed Text) */}
          {hasTypedText && (
            <div className="flex gap-2 p-1 rounded-xl bg-slate-100 dark:bg-white/5">
              <button
                type="button"
                onClick={() => setMode("images")}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === "images"
                    ? "bg-white dark:bg-[#1e293b] text-foreground shadow-xs"
                    : "text-muted-foreground"
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{isBn ? "মূল ছবি / স্ক্যান" : "Scans & Photos"}</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("typed")}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === "typed"
                    ? "bg-white dark:bg-[#1e293b] text-foreground shadow-xs"
                    : "text-muted-foreground"
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{isBn ? "টাইপ করা টেক্সট" : "Typed Text"}</span>
              </button>
            </div>
          )}

          {/* Visual Preview Area */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] p-4">
            {isGenerating ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-muted-foreground">
                <Loader2 className="w-7 h-7 animate-spin text-blue-500" />
                <p className="text-xs font-medium">
                  {isBn ? "A4 PDF তৈরি হচ্ছে..." : "Making A4 PDF..."}
                </p>
              </div>
            ) : generated ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    A4 PDF •{" "}
                    {isBn
                      ? `${generated.pageCount} পৃষ্ঠা`
                      : `${generated.pageCount} ${generated.pageCount === 1 ? "page" : "pages"}`}
                  </span>
                  <span className="font-mono">{formatPdfBytes(generated.sizeBytes)}</span>
                </div>

                {mode === "typed" && generated.typedHtml ? (
                  <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white overflow-hidden h-56">
                    <iframe
                      title="Typed PDF preview"
                      srcDoc={generated.typedHtml}
                      className="w-full h-full border-0"
                    />
                  </div>
                ) : !isNative && generated.objectUrl ? (
                  <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white overflow-hidden h-56">
                    <iframe
                      title="PDF preview"
                      src={generated.objectUrl}
                      className="w-full h-full border-0"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {thumbUrls.map((item) => (
                      <div
                        key={item.id}
                        className="relative aspect-[3/4] rounded-lg overflow-hidden border border-slate-200 dark:border-white/10 bg-white flex items-center justify-center"
                      >
                        <img
                          src={item.url}
                          alt={`Page ${item.pageNum}`}
                          className="w-full h-full object-contain"
                          style={{ transform: `rotate(${item.rotation}deg)` }}
                        />
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold">
                          {item.pageNum}
                        </span>
                      </div>
                    ))}
                    {targetPages.length > 6 && (
                      <div className="aspect-[3/4] rounded-lg border border-dashed border-slate-300 dark:border-white/15 flex items-center justify-center text-xs font-semibold text-muted-foreground">
                        +{targetPages.length - 6}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* Editable File Name */}
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
              {isBn ? "ফাইলের নাম" : "File name"}
            </label>
            <input
              type="text"
              value={fileName}
              onChange={(e) => {
                setFileName(e.target.value);
                setSavedNotice(false);
              }}
              placeholder="Note_2026-12-15.pdf"
              className="input-field w-full text-sm py-2.5 px-3.5 rounded-xl"
            />
          </div>

          {/* Status / Error / Info */}
          {savedNotice && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{isBn ? "সেভ হয়েছে!" : "Saved!"}</span>
            </div>
          )}

          {infoMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-700 dark:text-blue-300 text-xs">
              {infoMsg}
            </div>
          )}

          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-300 text-xs">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer: Two Large Buttons (Share + Download) */}
        <div className="p-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-slate-100 dark:border-white/10 grid grid-cols-2 gap-3 shrink-0">
          <button
            type="button"
            disabled={isGenerating || !generated || isSharing}
            onClick={handleShare}
            className="py-3.5 px-4 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition-all active:scale-[0.98] cursor-pointer"
          >
            {isSharing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Share2 className="w-4 h-4" />
            )}
            <span>{isBn ? "শেয়ার করুন" : "Share"}</span>
          </button>

          <button
            type="button"
            disabled={isGenerating || !generated || isSaving}
            onClick={handleDownload}
            className="py-3.5 px-4 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50 transition-all active:scale-[0.98] cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>
              {savedNotice
                ? isBn
                  ? "সেভ হয়েছে"
                  : "Saved"
                : isBn
                ? "ডাউনলোড"
                : "Download"}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
