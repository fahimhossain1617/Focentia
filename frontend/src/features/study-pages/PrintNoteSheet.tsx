"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, FileDown, Loader2, Printer, X } from "lucide-react";
import { isNativePlatform } from "../../lib/backendUrl";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { FocentiaNative } from "../../plugins/focentia-native";
import { getEffectiveScanRotation, renderPageDisplayToJpegDataUrl } from "./scanEnhancer";
import {
  buildPrintDocumentHtml,
  extractBundledPrintCss,
  pageHasTypedContent,
  summarizePrintVersions,
  type PrintBuildPageInput,
  type PrintVersionChoice,
} from "./printDocumentBuilder";
import type { StudyPageRecord } from "./types";

interface PrintNoteSheetProps {
  open: boolean;
  noteTitle: string;
  pages: StudyPageRecord[];
  lang: "en" | "bn";
  onClose: () => void;
  onShowToast: (msg: string, type?: "success" | "error" | "info") => void;
}

/**
 * Glass-style Print / Save as PDF bottom sheet (Problem 6).
 * - Pages: All pages (default) or Select pages (thumbnails with checkmarks)
 * - Version: Typed (default) / Original with live count hint ("3 typed, 1 original")
 * - Primary button: Print (Android PrintManager / Web hidden iframe print)
 * - Secondary button: Save as PDF (Android MediaStore Downloads / Web print-to-PDF)
 */
export default function PrintNoteSheet({
  open,
  noteTitle,
  pages,
  lang,
  onClose,
  onShowToast,
}: PrintNoteSheetProps) {
  const isBn = lang === "bn";
  const isNative = isNativePlatform();

  const [scope, setScope] = useState<"all" | "select">("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [version, setVersion] = useState<PrintVersionChoice>("typed");
  const [busyAction, setBusyAction] = useState<"print" | "save_pdf" | null>(null);

  useEffect(() => {
    if (open) {
      setScope("all");
      setSelectedIds(pages.map((p) => p.id));
      const anyTyped = pages.some((p) => pageHasTypedContent(p));
      setVersion(anyTyped ? "typed" : "original");
      setBusyAction(null);
    }
  }, [open, pages]);

  useSubViewBack({
    active: open,
    subViewName: "study-pages-print-sheet",
    page: "pdf",
    onBack: () => {
      if (!busyAction) onClose();
    },
  });

  // Thumbnails for Select pages grid
  const thumbUrls = useMemo(() => {
    if (!open || scope !== "select") return new Map<string, { url: string; rotation: number }>();
    const map = new Map<string, { url: string; rotation: number }>();
    for (const p of pages) {
      const useScan = p.displayMode === "scan" && Boolean(p.scanBlob);
      const blob = useScan && p.scanBlob ? p.scanBlob : p.imageBlob;
      map.set(p.id, {
        url: URL.createObjectURL(blob),
        rotation: useScan ? getEffectiveScanRotation(p) : p.rotation || 0,
      });
    }
    return map;
  }, [open, scope, pages]);

  useEffect(() => {
    return () => {
      thumbUrls.forEach((v) => URL.revokeObjectURL(v.url));
    };
  }, [thumbUrls]);

  if (!open || typeof document === "undefined") return null;

  const targetPages =
    scope === "all"
      ? pages
      : pages.filter((p) => selectedIds.includes(p.id));

  const { typedCount, originalCount } = summarizePrintVersions(targetPages, version);

  const hintText = isBn
    ? `${typedCount} টাইপড, ${originalCount} আসল`
    : `${typedCount} typed, ${originalCount} original`;

  const toggleSelectPage = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const prepareAndExecute = async (action: "print" | "save_pdf") => {
    if (targetPages.length === 0 || busyAction) return;
    setBusyAction(action);

    try {
      const bundledCss = extractBundledPrintCss();

      if (isNative) {
        // Native Android: write images and HTML into cache/print/<jobId>/ individually
        // so we NEVER send a multi-megabyte HTML string with base64 images over the bridge.
        const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const items: PrintBuildPageInput[] = [];
        let folderPath = "";

        for (let i = 0; i < targetPages.length; i++) {
          const p = targetPages[i];
          const useTyped = version === "typed" && pageHasTypedContent(p);
          if (useTyped) {
            items.push({ page: p });
          } else {
            const dataUrl = await renderPageDisplayToJpegDataUrl(p, 2400, 0.85);
            const imgName = `page_${i}.jpg`;
            const staged = await FocentiaNative.stagePrintAsset({
              jobId,
              fileName: imgName,
              content: dataUrl,
              isBase64: true,
            });
            folderPath = staged.folderPath;
            items.push({ page: p, originalImageSrc: imgName });
          }
        }

        const doc = buildPrintDocumentHtml({
          noteTitle,
          items,
          version,
          lang,
          extraFontAndKatexCss: bundledCss,
        });

        const htmlStaged = await FocentiaNative.stagePrintAsset({
          jobId,
          fileName: "index.html",
          content: doc.html,
          isBase64: false,
        });
        folderPath = htmlStaged.folderPath || folderPath;

        if (action === "print") {
          await FocentiaNative.printNote({
            jobName: doc.jobName,
            folderPath,
          });
          onClose();
        } else {
          const savedRes = await FocentiaNative.saveNotePdf({
            fileName: doc.pdfFileName,
            folderPath,
          });
          if (savedRes.saved) {
            onShowToast(
              isBn
                ? `ডাউনলোডে সেভ হয়েছে: ${doc.pdfFileName}`
                : `Saved to Downloads: ${doc.pdfFileName}`,
              "success"
            );
            onClose();
          } else if (!savedRes.cancelled) {
            throw new Error("Save failed");
          }
        }
        return;
      }

      // Web / non-native fallback: build print HTML and print via hidden iframe
      const items: PrintBuildPageInput[] = await Promise.all(
        targetPages.map(async (p) => {
          const useTyped = version === "typed" && pageHasTypedContent(p);
          if (useTyped) return { page: p };
          const dataUrl = await renderPageDisplayToJpegDataUrl(p, 2400, 0.85);
          return { page: p, originalImageSrc: dataUrl };
        })
      );

      const doc = buildPrintDocumentHtml({
        noteTitle,
        items,
        version,
        lang,
        extraFontAndKatexCss: bundledCss,
      });

      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.setAttribute("aria-hidden", "true");
      document.body.appendChild(iframe);

      const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!frameDoc || !iframe.contentWindow) {
        document.body.removeChild(iframe);
        throw new Error("Print frame unavailable");
      }

      frameDoc.open();
      frameDoc.write(doc.html);
      frameDoc.close();

      await new Promise<void>((resolve) => {
        const win = iframe.contentWindow!;
        const trigger = () => {
          setTimeout(() => {
            try {
              win.focus();
              win.print();
            } catch {
              // ignore
            }
            setTimeout(() => {
              if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
            }, 1500);
            resolve();
          }, 180);
        };
        if (frameDoc.fonts && frameDoc.fonts.ready) {
          frameDoc.fonts.ready.then(trigger).catch(trigger);
        } else {
          setTimeout(trigger, 250);
        }
      });

      onClose();
    } catch {
      onShowToast(
        isBn
          ? "প্রিন্ট প্রস্তুত করা যায়নি। আবার চেষ্টা করুন।"
          : "Could not prepare the print. Please try again.",
        "error"
      );
    } finally {
      setBusyAction(null);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10002] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs animate-in fade-in duration-200"
      style={{ paddingTop: "var(--page-safe-top)" }}
      onClick={() => {
        if (!busyAction) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isBn ? "প্রিন্ট" : "Print"}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] border border-slate-200/80 dark:border-white/15 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xl p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] shadow-2xl space-y-4 animate-in slide-in-from-bottom-4 duration-200"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-base font-bold text-foreground">
              {isBn ? "প্রিন্ট" : "Print"}
            </h3>
          </div>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={onClose}
            aria-label={isBn ? "বন্ধ করুন" : "Close"}
            className="p-1.5 rounded-full text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pages Choice: All pages vs Select pages */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">
            {isBn ? "পৃষ্ঠা" : "Pages"}
          </p>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.06]">
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                scope === "all"
                  ? "bg-[#223A5E] text-white dark:bg-blue-600 shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isBn ? `সব পৃষ্ঠা (${pages.length})` : `All pages (${pages.length})`}
            </button>
            <button
              type="button"
              onClick={() => setScope("select")}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                scope === "select"
                  ? "bg-[#223A5E] text-white dark:bg-blue-600 shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isBn ? "পৃষ্ঠা বাছুন" : "Select pages"}
            </button>
          </div>

          {scope === "select" && (
            <div className="grid grid-cols-4 gap-2 max-h-44 overflow-y-auto pt-1 pr-0.5">
              {pages.map((p, idx) => {
                const picked = selectedIds.includes(p.id);
                const thumb = thumbUrls.get(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleSelectPage(p.id)}
                    className={`relative aspect-[210/297] rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                      picked
                        ? "border-blue-600 ring-1 ring-blue-500/40"
                        : "border-slate-200 dark:border-white/10 opacity-55"
                    }`}
                  >
                    {thumb && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumb.url}
                        alt={`Page ${idx + 1}`}
                        className="w-full h-full object-cover"
                        style={{
                          transform: thumb.rotation ? `rotate(${thumb.rotation}deg)` : undefined,
                        }}
                      />
                    )}
                    <span className="absolute bottom-1 left-1 w-4 h-4 rounded-full bg-slate-900/80 text-white text-[9px] font-bold flex items-center justify-center">
                      {idx + 1}
                    </span>
                    {picked && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center">
                        <Check className="w-2.5 h-2.5" strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Version Segmented Choice: Typed (default) / Original + small hint */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-muted-foreground">
              {isBn ? "ভার্সন" : "Version"}
            </p>
            <span className="text-[11px] text-muted-foreground tabular-nums">{hintText}</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.06]">
            <button
              type="button"
              onClick={() => setVersion("typed")}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                version === "typed"
                  ? "bg-[#223A5E] text-white dark:bg-blue-600 shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isBn ? "টাইপড" : "Typed"}
            </button>
            <button
              type="button"
              onClick={() => setVersion("original")}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                version === "original"
                  ? "bg-[#223A5E] text-white dark:bg-blue-600 shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isBn ? "আসল" : "Original"}
            </button>
          </div>
        </div>

        {/* Actions: Primary Print + Secondary Save as PDF */}
        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            disabled={targetPages.length === 0 || Boolean(busyAction)}
            onClick={() => void prepareAndExecute("print")}
            className="w-full h-11 rounded-xl text-sm font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-45 inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.985] cursor-pointer"
          >
            {busyAction === "print" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Printer className="w-4 h-4" />
            )}
            <span>{isBn ? "প্রিন্ট করুন" : "Print"}</span>
          </button>

          <button
            type="button"
            disabled={targetPages.length === 0 || Boolean(busyAction)}
            onClick={() => void prepareAndExecute("save_pdf")}
            className="w-full h-10 rounded-xl text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 disabled:opacity-45 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {busyAction === "save_pdf" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span>{isBn ? "PDF হিসেবে সেভ করুন" : "Save as PDF"}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
